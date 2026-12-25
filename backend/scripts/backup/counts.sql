-- Zeilenzahl aller Tabellen in public und auth: schema.tabelle <TAB> Anzahl
select format('select %L, count(*) from %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public', 'auth') and c.relkind = 'r'
  and c.relname not in ('spatial_ref_sys', 'schema_migrations')
order by 1
\gexec
