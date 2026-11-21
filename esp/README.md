# Seguimiento de mascotas · Grupo 8

## Backend local

PostgreSQL y pgAdmin corren en Docker Compose. NestJS corre en el host y se
conecta a PostgreSQL mediante el puerto publicado en la interfaz local.

1. Dentro de `back-nest`, copiá `.env.example` a `.env` y completá las
   contraseñas de PostgreSQL y pgAdmin. Si ya inicializaste los volúmenes,
   usá las credenciales con las que los creaste.
2. Con Docker en ejecución, corré estos comandos desde la raíz del repositorio.

   ```powershell
   cd back-nest
   docker compose up -d --wait
   npm ci
   npm run start:dev
   ```

3. Abrí `http://localhost:3000/health`. El endpoint ejecuta `SELECT 1` y
   devuelve `{"status":"ok","database":"up"}` si PostgreSQL responde o HTTP 503
   si la conexión falla.

pgAdmin está disponible en `http://localhost:5050`. Iniciá sesión con las
variables `PGADMIN_DEFAULT_EMAIL` y `PGADMIN_DEFAULT_PASSWORD`. Al registrar
el servidor, usá el host `db`, el puerto `5432` y la base, el usuario y la
contraseña definidos en `.env`.
