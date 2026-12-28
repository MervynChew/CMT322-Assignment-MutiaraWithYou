-- The LRT line on the map: where each station is, and the line between them.
--
-- Before this, the app kept the places and the line in its own code. Now the map, the home page and the
-- dashboard read them from here, so a change in these two tables shows on every screen.
--
-- Sources, both read on 28 December 2026:
--   The stations: Wikipedia, "Mutiara Line".
--   The line: OpenStreetMap, (c) OpenStreetMap contributors (Open Database Licence), way 1409225088 (main
--   line) and way 1482584315 (sea link). Volunteers draw these, so this is not MRT Corp's own survey, and
--   the sea link can still change before it is built. We stop the line at its last stations: the track
--   behind them, where trains turn round, is left out.
--
-- How to move a station or change the line: see supabase/README.md.

-- ---------- Where the stations are ----------

alter table public.stations
  -- The order on the dashboard. In steps of 10, so a new station fits between two others.
  add column sort_order smallint unique,
  -- PostGIS point: longitude first, then latitude. The box check also catches a swapped pair.
  add column location extensions.geometry(Point, 4326) check (private.in_penang(location)),
  -- Landmarks and transport links within walking distance.
  add column nearby text[] not null default '{}'
    check (cardinality(nearby) <= 10 and array_position(nearby, null) is null),
  -- Where the two routes meet.
  add column interchange boolean not null default false,
  -- A train depot sits beside the station.
  add column depot boolean not null default false,
  -- In the plan, but not final yet.
  add column provisional boolean not null default false,
  -- No opening date has been published for it.
  add column opening_unknown boolean not null default false;

-- This does not touch the stage, so the "last updated" date of each stage stays the same.
update public.stations as s
set sort_order = v.sort_order,
  location = extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326),
  interchange = v.interchange,
  depot = v.depot,
  provisional = v.provisional,
  opening_unknown = v.opening_unknown,
  nearby = v.nearby
from (values
  ('S31', 10, 100.367285, 5.39428, false, false, false, false, array['KTM Butterworth', 'Sultan Abdul Halim Ferry Terminal', 'Rapid Penang bus terminal (local and interstate express buses)']),
  ('S30', 20, 100.368399, 5.400984, false, false, true, true, '{}'),
  ('S19', 30, 100.332009, 5.407334, true, false, false, false, '{}'),
  ('S20', 40, 100.332416, 5.412434, false, false, false, false, array['KOMTAR bus terminal', 'Menara KOMTAR', 'George Town UNESCO World Heritage Site']),
  ('S18', 50, 100.329001, 5.402163, false, false, false, false, '{}'),
  ('S17', 60, 100.324082, 5.396145, false, false, false, false, '{}'),
  ('S16', 70, 100.319139, 5.388961, false, false, false, false, '{}'),
  ('S15', 80, 100.316097, 5.375242, false, false, false, false, '{}'),
  ('S14', 90, 100.310642, 5.36675, false, false, false, false, '{}'),
  ('S13', 100, 100.310754, 5.360779, false, false, false, false, array['Universiti Sains Malaysia (USM)']),
  ('S12', 110, 100.303887, 5.349355, false, false, false, false, '{}'),
  ('S11', 120, 100.301205, 5.344077, false, true, false, false, array['Sungai Nibong bus terminal']),
  ('S10', 130, 100.294076, 5.333929, false, false, false, false, '{}'),
  ('S09', 140, 100.289439, 5.332799, false, false, false, false, '{}'),
  ('S08', 150, 100.278008, 5.326704, false, false, false, false, array['SPICE Arena']),
  ('S07', 160, 100.284028, 5.320246, false, false, false, false, '{}'),
  ('S06', 170, 100.286411, 5.314701, false, false, false, false, '{}'),
  ('S05', 180, 100.282626, 5.308758, false, false, false, false, array['Bayan Lepas Free Industrial Zone (FIZ)']),
  ('S04', 190, 100.276793, 5.302769, false, false, false, false, '{}'),
  ('S03', 200, 100.266193, 5.295223, false, false, false, false, '{}'),
  ('S02', 210, 100.257324, 5.282445, false, false, false, false, '{}'),
  ('A01', 220, 100.263003, 5.261666, false, true, true, false, '{}')
) as v (code, sort_order, lng, lat, interchange, depot, provisional, opening_unknown, nearby)
where s.code = v.code;

-- From now on every station needs a place and an order.
alter table public.stations
  alter column sort_order set not null,
  alter column location set not null;

comment on table public.stations is 'The LRT stations: where each one is and its construction stage. Anyone can read them; only a verified admin (aal2) can change the stage. The rest is changed here, by the database owner.';
comment on column public.stations.location is 'Where the station is: longitude first, then latitude. The line follows it (see station_links).';

-- ---------- The line between the stations ----------

-- One row is the piece of line from one station to the next. The app joins the pieces in this order, and
-- always starts and ends each one at the stations' own location. So moving a station moves the line too.
create table public.station_links (
  -- The order along the line, in steps of 10 as well.
  sort_order smallint primary key,
  from_station text not null references public.stations (code),
  to_station text not null references public.stations (code),
  -- 'main' = KOMTAR to PSR-A. 'sea' = Penang Sentral to Macallum.
  route text not null check (route in ('main', 'sea')),
  -- The piece with its curves, from the first station to the second.
  path extensions.geometry(LineString, 4326) not null
    check (private.in_penang(path) and extensions.st_npoints(path) <= 500),
  constraint station_links_two_stations check (from_station <> to_station),
  unique (from_station, to_station)
);

comment on table public.station_links is 'The LRT line, in pieces from one station to the next. Anyone can read it; only the database owner can change it.';

-- Every foreign key gets an index. (from_station already has one, from "unique" above.)
create index station_links_to_station_idx on public.station_links (to_station);

insert into public.station_links (sort_order, from_station, to_station, route, path)
select v.sort_order, v.from_station, v.to_station, v.route, extensions.st_geomfromtext(v.path, 4326)
from (values
  (10, 'S31', 'S30', 'sea', 'LINESTRING(100.367285 5.39428, 100.36727 5.394785, 100.367232 5.395116, 100.367278 5.395582, 100.368399 5.400984)'),
  (20, 'S30', 'S19', 'sea', 'LINESTRING(100.368399 5.400984, 100.369069 5.404368, 100.369061 5.4045, 100.369 5.404616, 100.368881 5.404712, 100.367945 5.404966,
    100.366529 5.405383, 100.366231 5.40545, 100.365941 5.405452, 100.365622 5.405414, 100.365107 5.405314, 100.364739 5.405274,
    100.364433 5.405273, 100.364072 5.405274, 100.363716 5.405275, 100.36335 5.405276, 100.36299 5.405277, 100.362665 5.405278,
    100.362213 5.405279, 100.359848 5.405286, 100.355296 5.405299, 100.350745 5.405312, 100.348379 5.405318, 100.347784 5.40532,
    100.347423 5.405321, 100.347062 5.405322, 100.346737 5.405323, 100.346376 5.405324, 100.346015 5.405325, 100.345654 5.405326,
    100.345293 5.405327, 100.344968 5.405328, 100.344382 5.40533, 100.343299 5.405333, 100.341498 5.405338, 100.340415 5.405341,
    100.339964 5.405342, 100.339603 5.405343, 100.339243 5.405366, 100.338889 5.405435, 100.338428 5.405604, 100.338242 5.405704,
    100.336548 5.406705, 100.336372 5.40691, 100.335266 5.409054, 100.335126 5.409231, 100.334907 5.409389, 100.33467 5.409445,
    100.334426 5.409409, 100.334139 5.409247, 100.333626 5.408941, 100.333328 5.40879, 100.33285 5.408406, 100.332009 5.407334)'),
  (30, 'S20', 'S19', 'main', 'LINESTRING(100.332416 5.412434, 100.332722 5.412301, 100.333418 5.411926, 100.333745 5.411693, 100.333947 5.411425, 100.334384 5.410674,
    100.334464 5.410392, 100.334454 5.410192, 100.334409 5.409991, 100.334335 5.409817, 100.334174 5.409543, 100.333876 5.409149,
    100.333574 5.408988, 100.333275 5.408831, 100.333007 5.408622, 100.332787 5.408432, 100.332009 5.407334)'),
  (40, 'S19', 'S18', 'main', 'LINESTRING(100.332009 5.407334, 100.330822 5.405631, 100.330374 5.404889, 100.330311 5.404719, 100.330265 5.404541, 100.330247 5.404365,
    100.330175 5.40416, 100.329608 5.403113, 100.329326 5.402645, 100.329001 5.402163)'),
  (50, 'S18', 'S17', 'main', 'LINESTRING(100.329001 5.402163, 100.327928 5.400542, 100.327664 5.400149, 100.327387 5.399785, 100.324743 5.396945, 100.324082 5.396145)'),
  (60, 'S17', 'S16', 'main', 'LINESTRING(100.324082 5.396145, 100.320868 5.392203, 100.320304 5.39147, 100.319986 5.391005, 100.319751 5.39051, 100.319139 5.388961)'),
  (70, 'S16', 'S15', 'main', 'LINESTRING(100.319139 5.388961, 100.318623 5.387888, 100.317987 5.386611, 100.317821 5.386238, 100.317749 5.385895, 100.317713 5.385629,
    100.317665 5.385323, 100.317605 5.385009, 100.317458 5.384584, 100.317256 5.384132, 100.31712 5.383571, 100.31709 5.382908,
    100.317176 5.382207, 100.317459 5.380985, 100.317545 5.380356, 100.317545 5.37991, 100.317448 5.379455, 100.317359 5.379036,
    100.316647 5.376705, 100.316097 5.375242)'),
  (80, 'S15', 'S14', 'main', 'LINESTRING(100.316097 5.375242, 100.315676 5.374282, 100.315434 5.374034, 100.315128 5.373855, 100.314729 5.373799, 100.314142 5.37387,
    100.313638 5.37374, 100.313185 5.373505, 100.312656 5.373279, 100.31211 5.373075, 100.311577 5.372902, 100.310975 5.372824,
    100.31048 5.372814, 100.310037 5.372778, 100.309726 5.372681, 100.309547 5.37246, 100.30951 5.372193, 100.30958 5.371931,
    100.309804 5.371506, 100.309948 5.371146, 100.310041 5.370744, 100.310087 5.370382, 100.310175 5.368369, 100.310642 5.36675)'),
  (90, 'S14', 'S13', 'main', 'LINESTRING(100.310642 5.36675, 100.310898 5.36596, 100.311002 5.365423, 100.311113 5.364368, 100.311139 5.363466, 100.311116 5.362746,
    100.310754 5.360779)'),
  (100, 'S13', 'S12', 'main', 'LINESTRING(100.310754 5.360779, 100.310165 5.35784, 100.310043 5.357357, 100.309747 5.356569, 100.309432 5.355877, 100.309108 5.355346,
    100.308724 5.354825, 100.308193 5.354305, 100.307705 5.353879, 100.30684 5.353392, 100.305785 5.352875, 100.305274 5.352503,
    100.304968 5.35221, 100.304674 5.351842, 100.304419 5.351393, 100.304241 5.350961, 100.304104 5.350416, 100.303887 5.349355)'),
  (110, 'S12', 'S11', 'main', 'LINESTRING(100.303887 5.349355, 100.303706 5.348544, 100.303601 5.348169, 100.303484 5.34784, 100.30335 5.347583, 100.303215 5.34739,
    100.303028 5.347113, 100.302877 5.346866, 100.30264 5.34647, 100.301205 5.344077)'),
  (120, 'S11', 'S10', 'main', 'LINESTRING(100.301205 5.344077, 100.300581 5.342973, 100.300234 5.342226, 100.299282 5.33987, 100.298723 5.338415, 100.298233 5.337457,
    100.298009 5.33705, 100.297758 5.336659, 100.297393 5.336228, 100.296617 5.335425, 100.29626 5.335008, 100.29594 5.33474,
    100.295612 5.334574, 100.295176 5.334427, 100.294554 5.334168, 100.294076 5.333929)'),
  (130, 'S10', 'S09', 'main', 'LINESTRING(100.294076 5.333929, 100.293302 5.333525, 100.292637 5.333052, 100.292058 5.332712, 100.291784 5.332569, 100.291489 5.33254,
    100.291084 5.332578, 100.290269 5.3327, 100.289439 5.332799)'),
  (140, 'S09', 'S08', 'main', 'LINESTRING(100.289439 5.332799, 100.288704 5.332839, 100.288012 5.332771, 100.286805 5.332522, 100.285632 5.332251, 100.284589 5.331988,
    100.282007 5.331299, 100.281113 5.331036, 100.280468 5.33084, 100.279899 5.330588, 100.279467 5.330302, 100.279096 5.329959,
    100.278777 5.329448, 100.278527 5.328898, 100.278368 5.328388, 100.278008 5.326704)'),
  (150, 'S08', 'S07', 'main', 'LINESTRING(100.278008 5.326704, 100.277526 5.324516, 100.277473 5.323739, 100.277534 5.323162, 100.277718 5.322641, 100.278035 5.322154,
    100.27844 5.321678, 100.278921 5.321239, 100.27929 5.321027, 100.279717 5.320862, 100.280376 5.320736, 100.281084 5.320644,
    100.281908 5.32057, 100.282551 5.320503, 100.283296 5.320373, 100.284028 5.320246)'),
  (160, 'S07', 'S06', 'main', 'LINESTRING(100.284028 5.320246, 100.284897 5.320093, 100.285497 5.319868, 100.286266 5.31949, 100.287137 5.319017, 100.287666 5.318697,
    100.287969 5.318433, 100.288031 5.318141, 100.287957 5.317839, 100.287788 5.317503, 100.287205 5.316434, 100.286819 5.315631,
    100.286411 5.314701)'),
  (170, 'S06', 'S05', 'main', 'LINESTRING(100.286411 5.314701, 100.28599 5.313922, 100.285498 5.313185, 100.282626 5.308758)'),
  (180, 'S05', 'S04', 'main', 'LINESTRING(100.282626 5.308758, 100.281472 5.30703, 100.281132 5.30663, 100.280512 5.305995, 100.279967 5.305467, 100.278555 5.304073,
    100.278283 5.30382, 100.277844 5.303483, 100.276793 5.302769)'),
  (190, 'S04', 'S03', 'main', 'LINESTRING(100.276793 5.302769, 100.273514 5.300555, 100.271083 5.298924, 100.269776 5.297937, 100.269444 5.297635, 100.269182 5.29738,
    100.268875 5.297111, 100.268509 5.296889, 100.268035 5.296692, 100.267619 5.296624, 100.267319 5.296558, 100.267014 5.296397,
    100.266821 5.296138, 100.266671 5.29583, 100.266444 5.295511, 100.266193 5.295223)'),
  (200, 'S03', 'S02', 'main', 'LINESTRING(100.266193 5.295223, 100.265356 5.294554, 100.264826 5.293994, 100.264311 5.293481, 100.264067 5.293257, 100.263892 5.293219,
    100.263714 5.29325, 100.263415 5.293414, 100.26316 5.293493, 100.262882 5.293424, 100.262619 5.293271, 100.262384 5.293017,
    100.262136 5.292693, 100.261979 5.292347, 100.261788 5.291796, 100.261597 5.291289, 100.261385 5.290808, 100.261169 5.290474,
    100.260756 5.289872, 100.260485 5.289389, 100.260272 5.288888, 100.25946 5.287407, 100.259112 5.286408, 100.258964 5.285798,
    100.258868 5.285185, 100.258806 5.284629, 100.258705 5.284156, 100.258601 5.283717, 100.258418 5.283342, 100.258137 5.282997,
    100.257787 5.282728, 100.257324 5.282445)'),
  (210, 'S02', 'A01', 'main', 'LINESTRING(100.257324 5.282445, 100.256376 5.281745, 100.255505 5.281023, 100.254476 5.280045, 100.253942 5.279412, 100.253542 5.278733,
    100.253361 5.277988, 100.253379 5.277196, 100.253749 5.276206, 100.256274 5.27343, 100.263622 5.26579, 100.264072 5.264853,
    100.264156 5.263437, 100.263805 5.262504, 100.263003 5.261666)')
) as v (sort_order, from_station, to_station, route, path);

-- ---------- Who may do what ----------

-- Everyone may read the new columns. Nobody may write them through the website: the right to change
-- "stage" is still the only one, and only a verified admin passes its row rule.
grant select (sort_order, location, nearby, interchange, depot, provisional, opening_unknown)
  on table public.stations to anon, authenticated;

-- Row Level Security: the database checks every row itself, whatever the app does.
alter table public.station_links enable row level security;

revoke all on table public.station_links from anon, authenticated;
grant select on table public.station_links to anon, authenticated;

create policy "Anyone can read the line"
  on public.station_links for select
  to anon, authenticated
  using (true);
