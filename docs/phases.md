# Fases

[English](phases.en.md) · [Índice](../README.md#documentos)

El proyecto se construyó por partes, cada una comprobada antes de seguir. Primero los contratos y el backend; después, lo que depende de ellos.

| Fase                  | Qué se construyó                                                                           | Cómo se comprobó                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| **0. Base**           | Estructura, reglas de estilo, contratos de eventos, servicios de datos y CI                | Los servicios arrancan sanos y los permisos de la base son los previstos              |
| **1. API**            | Cuentas, sesiones con renovación, tareas, límites de uso y OpenAPI                         | Integración con PostgreSQL y Redis reales, accesos cruzados y solicitudes simultáneas |
| **2. Mensajería**     | Outbox, relay y solicitudes de reporte                                                     | RabbitMQ apagado y encendido, y varios relays a la vez, sin perder eventos            |
| **3. Worker**         | Métricas, reportes, reintentos, cola de fallidos y reproceso                               | Mensajes repetidos, desordenados y no válidos; base caída                             |
| **4. Frontend**       | Sesión, tareas y reporte                                                                   | Pruebas de componentes, con errores y sesión vencida                                  |
| **5. Integración**    | Imágenes sin root, Nginx, instalador de Linux, copias de seguridad, caja negra y navegador | El sistema completo en contenedores, de punta a punta                                 |
| **6. Observabilidad** | Métricas, trazas, panel y alertas                                                          | Una misma traza une la solicitud, el relay y el worker                                |
| **7. AWS**            | Diagrama, Terraform y roles de permisos mínimos                                            | Validación, pruebas simuladas y análisis de seguridad; sin desplegar                  |
| **8. Endurecimiento** | Prueba de carga y revisión de seguridad                                                    | Metas de tiempo cumplidas y ningún evento perdido                                     |
| **Interfaz**          | Rediseño, proyectos, pasos, orden manual, historial, resumen, temas e idiomas              | Pruebas de navegador y accesibilidad en escritorio y celular                          |
| **9. Documentación**  | Esta documentación, en español e inglés                                                    | Instalación desde una copia limpia siguiendo solo el README                           |

## Problemas que aparecieron en el camino

Las pruebas y revisiones encontraron fallas reales. Estas son las que más enseñaron:

- **Cerrar sesión mientras otra pestaña la renovaba** podía dejar un token vivo. Ahora los cambios de una misma sesión van en fila.
- **Una clave de idempotencia reutilizada** con otro contenido devolvía la tarea equivocada. Ahora responde `422`.
- **El límite de uso se podía evitar** enviando una dirección falsa en una cabecera. Ahora Nginx la reemplaza y hay una prueba que lo vigila.
- **Perder la conexión con la base o la cola** detenía algunos procesos. Ahora se reconectan solos.
- **Un mensaje con un tipo inventado** podía crear métricas sin fin. Ahora se agrupan como desconocidos.
- **Restaurar una copia de una versión anterior** fallaba a la mitad. Ahora un script reemplaza todo o nada.

El detalle está en el historial de Git, con un commit por cambio.
