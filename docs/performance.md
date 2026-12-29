# Rendimiento

[English](performance.en.md) · [Índice](../README.md#documentos)

## Resultados

Medido el 29 de diciembre de 2026 con **un millón de tareas** de 2000 usuarios, durante 30 segundos. Usan la aplicación los 50 usuarios con más tareas.

| Medida                                | Resultado        | Meta                |
| ------------------------------------- | ---------------- | ------------------- |
| Solicitudes por segundo               | 421              | —                   |
| Lecturas, p95 / p99                   | 3.7 ms / 14.0 ms | < 100 ms / < 250 ms |
| Escrituras, p95 / p99                 | 5.7 ms / 18.5 ms | < 150 ms / < 300 ms |
| Sesiones, p95                         | 31.3 ms          | < 500 ms            |
| Reporte de principio a fin, p95       | 620 ms           | < 3000 ms           |
| Comprobaciones correctas              | 13 432 de 13 432 | > 99 %              |
| Eventos creados / perdidos / fallidos | 1954 / 0 / 0     | 0 perdidos          |

_p95 = el 95 % de las solicitudes tardó eso o menos._

**Cómo leerlo.** 421 por segundo es la carga enviada, no el máximo que soporta; no se buscó el punto de quiebre. Todo corrió en una sola máquina (Apple M1 Max; Docker con 10 CPU y 8 GB), incluido el generador de carga, sin Nginx ni red real. En un servidor los tiempos serán otros.

Las sesiones tardan más a propósito: Argon2id hace lento comprobar una contraseña.

## Repetir la medición

Necesita [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) y Docker.

```bash
npm run test:load                                      # un millón de tareas, 30 s
RATE=200 DURATION=60s TASKS=300000 npm run test:load   # a medida
```

Usa su propia base, puertos y contraseñas, y los borra al terminar: no toca tus datos. Falla si no se cumple una meta, si se pierde un evento o si falta un índice.

## Consultas principales

| Consulta                        | Media   |
| ------------------------------- | ------- |
| Cálculo del reporte (worker)    | 0.77 ms |
| Columna del tablero, 100 tareas | 0.21 ms |
| Crear una tarea                 | 0.13 ms |
| Página profunda de la lista     | 0.11 ms |
| Primera página de la lista      | 0.09 ms |
| Editar una tarea                | 0.09 ms |

Una página profunda cuesta casi lo mismo que la primera, y ninguna consulta de tareas leyó la tabla completa.

## Qué lo hace rápido

- **Páginas por posición, no por número.** La base salta directo al lugar con el índice, en vez de contar filas.
- **Índices hechos para cada pantalla.** Ver [Base de datos](database.md#índices).
- **El reporte se calcula aparte.** No ocupa a la API.
- **Mover una tarea cambia una sola fila.** No se renumera la columna.
- **El relay publica en lotes** de hasta 100 eventos.
- **Archivos del frontend con caché de un año.** Su nombre cambia con el contenido.
- **Tiempos máximos en todo.** Una consulta de la API se corta a los 5 segundos, así que una falla no acumula solicitudes.

## Límites conocidos

- **La búsqueda de texto** recorre las tareas del usuario, porque no tiene índice propio. No está en la prueba de carga.
- **El resumen** cuenta todas las tareas del usuario en cada visita. Tampoco está en la prueba.
- **La API usa hasta 10 conexiones** por proceso. Para crecer, se agregan procesos.
