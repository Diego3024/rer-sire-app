-- Normaliza espacios y mayúsculas al comparar nombres, incluyendo cuentas inactivas.
CREATE UNIQUE INDEX usuario_nombre_unico_idx
  ON usuario (lower(btrim(regexp_replace(nombre, '[[:space:]]+', ' ', 'g'))));
