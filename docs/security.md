# Seguridad

[English](security.en.md) · [Índice](../README.md#documentos)

## Controles

| Riesgo                                   | Control                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------- |
| Robo de contraseñas                      | Argon2id con el costo mínimo que recomienda OWASP. Nunca se devuelven ni se registran   |
| Probar muchas contraseñas                | 10 intentos por minuto por dirección y 20 cada 15 minutos por cuenta                    |
| Descubrir quién tiene cuenta al entrar   | Misma respuesta y mismo trabajo si el correo no existe                                  |
| Robo del token en la página              | El de acceso vive en memoria 15 minutos; el de renovación, en una cookie `HttpOnly`     |
| Robo del token de renovación             | Sirve una vez. Reutilizar uno viejo cierra toda la sesión. En la base solo está su hash |
| Solicitudes desde otros sitios (CSRF)    | Cookie `SameSite=Strict`, limitada a `/api/v1/auth`, y comprobación de `Origin`         |
| Ver datos ajenos                         | Cada consulta filtra por usuario; lo ajeno responde `404`                               |
| Inyección SQL                            | Todas las consultas van con parámetros                                                  |
| Código inyectado en la página (XSS)      | React escapa el texto y la política de contenido bloquea scripts ajenos                 |
| Datos inesperados                        | Se rechazan los campos desconocidos y los contenidos de más de 64 KB                    |
| Falsear la dirección para evitar límites | Nginx reemplaza `X-Forwarded-For`; la API solo confía en el proxy                       |
| Tokens falsificados                      | Se exigen algoritmo, emisor, destinatario y vencimiento                                 |

## Contraseñas del sistema

- No hay credenciales en el código. En el primer arranque, [`secrets.sh`](../infra/scripts/secrets.sh) las genera al azar y deja a cada servicio un archivo que solo él puede leer. Si se usa `.env`, Git lo ignora.
- La API no arranca con el secreto de ejemplo, ni con una cookie insegura fuera de localhost.
- El CI busca secretos en todo el historial con gitleaks.

## Permisos mínimos

- **Base de datos:** un usuario por servicio. El worker no puede leer las tareas ni los usuarios. Ver [Base de datos](database.md#usuarios-y-permisos).
- **Contenedores propios:** sin root, sistema de archivos de solo lectura y sin capacidades de Linux.
- **Red:** Nginx solo alcanza a la API. Los puertos se publican solo en `127.0.0.1`.
- **AWS:** un rol por servicio, y cada uno lee solo sus secretos. Ver [AWS](aws.md).

## Dependencias

Las versiones están fijadas en los archivos de bloqueo. El CI ejecuta `npm audit`, `pip-audit` y Trivy sobre las imágenes, y falla con vulnerabilidades altas o críticas que ya tengan solución.

## Datos personales

Los eventos solo llevan identificadores y fechas, nunca títulos ni descripciones. Cuando un mensaje no es válido, el worker registra qué campo falló, no su contenido.

## Riesgos aceptados

| Riesgo                                                                      | Motivo                                                                                          |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Tras cerrar sesión, un token de acceso ya emitido sirve hasta 15 minutos    | Evita consultar la base en cada solicitud. La sesión no se puede renovar                        |
| El registro revela si un correo ya tiene cuenta                             | Evitarlo requiere confirmar por correo, que aún no existe                                       |
| No hay verificación de correo, recuperación de contraseña ni segundo factor | Fuera del alcance de esta versión                                                               |
| El tráfico entre contenedores no va cifrado en local                        | Es una red privada de una sola máquina. En AWS, las conexiones a los datos y a la cola usan TLS |
| Sin Redis, cada proceso cuenta los límites por separado                     | Se prefiere seguir atendiendo                                                                   |
