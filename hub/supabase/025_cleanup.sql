-- Redundancy cleanup: old secrets table (moved in 023), unused reports table, dead Reservations settings,
-- and the plain-text Manager PIN and lock screen (personal PINs replace them).
drop table if exists shell.secrets;
drop table if exists reservations.reports;
update reservations.settings set data = data - 'closeOutReport' - 'autoPlace' - 'emails' - 'managerPin' - 'lockScreen';
