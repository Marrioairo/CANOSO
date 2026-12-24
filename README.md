# Canoso

App para el celular que organiza sedes, árbitros y ligas de basket.

- **Semana:** muestra las sedes y cuál es el siguiente paso. Armar una sede son 4 preguntas: dónde, cuándo, quiénes juegan y cuántos árbitros.
- **Sede:** partidos con marcador, y grupos de árbitros que se turnan, con una persona que anota si hace falta.
- **Ligas:** temporada regular, tabla con reglas FIBA y playoffs de 4, 8 o 12 equipos (con 12, del 5 al 12 juegan play-in).
- **Dictar o pegar:** lee mensajes de WhatsApp, respuestas de Meta AI, chats exportados (.txt) o dictado por voz.

Los datos se guardan solo en el teléfono. En "Más" se guardan y recuperan copias de seguridad.

## Enlaces para agentes

`agente.json` explica a un agente de IA cómo crear un enlace `#importar=...` que abre Canoso con los datos listos para revisar. Los datos van en la parte del enlace que el navegador no envía al servidor.

`conector.json` y `servidor.js` son la versión con servidor MCP propio, para agentes que puedan ejecutarlo en su entorno.

## Desarrollo

Son archivos estáticos, sin dependencias. Para instalarla en un teléfono hay que servirla por HTTPS.

```bash
python3 -m http.server 8000
```

Pruebas: `node --test`. Al publicar cambios, sube `VERSION` en `sw.js`.
