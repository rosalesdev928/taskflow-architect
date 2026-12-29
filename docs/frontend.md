# Frontend

[English](frontend.en.md) · [Índice](../README.md#documentos)

React 19 con Vite, servido por Nginx como archivos estáticos.

## Pantallas

| Pantalla         | Qué permite                                                       |
| ---------------- | ----------------------------------------------------------------- |
| Inicio de sesión | Entrar o crear una cuenta                                         |
| Tablero          | Ver las tareas por estado, arrastrarlas y agregarlas rápido       |
| Lista            | Las mismas tareas en filas, filtradas por estado                  |
| Resumen          | Totales, vencidas, completadas en 14 días y el reporte del worker |

![Inicio de sesión](images/login.png)

![Tablero en tema oscuro](images/board-dark.png)

![Resumen](images/overview.png)

La búsqueda (`Ctrl K` o `⌘ K`), la prioridad y el proyecto filtran el tablero y la lista. La sección y el proyecto van en la dirección, así que recargar, volver atrás o guardar un enlace funciona.

## Organización

| Carpeta o archivo                                  | Contenido                                                       |
| -------------------------------------------------- | --------------------------------------------------------------- |
| `http.ts`                                          | Una solicitud: tiempo máximo de 15 segundos y errores uniformes |
| `session.ts`                                       | Entrar, salir y renovar el token                                |
| `api.ts`                                           | Una función por endpoint, con sus tipos                         |
| `auth`, `tasks`, `projects`, `overview`, `reports` | Una carpeta por funcionalidad                                   |
| `i18n`                                             | Textos en español e inglés                                      |
| `styles`                                           | CSS propio, sin framework                                       |

## Datos

TanStack Query guarda las respuestas y las vuelve a pedir después de cada cambio. No hay un estado global aparte.

- **Mover una tarea** se ve al instante. Si la API lo rechaza, vuelve a su lugar con un aviso.
- **Si otra persona cambió la tarea**, se avisa y no se pierde lo escrito.
- **Al cambiar de usuario** se crea una caché nueva, para que nadie vea datos ajenos.
- **Sin conexión**, se muestra un error con opción de reintentar, en lugar de esperar en silencio.

## Sesión

El token de acceso está solo en memoria. En `localStorage` se guardan el id del usuario, el último reporte, el tema y el idioma; ninguna credencial.

Todas las pestañas comparten la cookie, así que un bloqueo del navegador (`navigator.locks`) permite que solo una la renueve a la vez. Cerrar sesión en una pestaña la cierra en todas.

## Idiomas

El selector **ES | EN** cambia todos los textos y las fechas sin recargar. Los textos están en [`es.ts`](../apps/web/src/i18n/es.ts) y [`en.ts`](../apps/web/src/i18n/en.ts). El inglés usa el tipo del español: si falta una traducción, la comprobación de tipos falla. Lo que escribe el usuario no se traduce.

## Tema

Claro, oscuro o el del sistema. Los colores son variables con `light-dark()`, y [`theme.js`](../apps/web/public/theme.js) aplica el elegido antes de dibujar la página, para que no parpadee.

## Accesibilidad

- Arrastrar nunca es la única forma: cada tarjeta tiene botones para moverla.
- Los diálogos devuelven el foco a lo que los abrió.
- Los avisos se anuncian a los lectores de pantalla.
- Las pruebas de navegador revisan las pantallas con axe, en tema claro y oscuro, en escritorio y celular.

## Seguridad en el navegador

La política de contenido es `default-src 'self'`: no se ejecuta código en línea ni de otros sitios. Las fuentes y los iconos se sirven desde la propia aplicación.
