# Canoso

App para el celular que organiza sedes, árbitros y ligas de basket.

- **Semana:** muestra las sedes y cuál es el siguiente paso. Armar una sede son 4 preguntas: dónde, cuándo, quiénes juegan y cuántos árbitros.
- **Sede:** partidos con marcador, y grupos de árbitros que se turnan, con una persona que anota si hace falta.
- **Ligas:** temporada regular, tabla con reglas FIBA y playoffs de 4, 8 o 12 equipos (con 12, del 5 al 12 juegan play-in).
- **Dictar o pegar:** lee mensajes de WhatsApp, respuestas de Meta AI, chats exportados (.txt) o dictado por voz.

Los datos se guardan solo en el teléfono. En "Más" se guardan y recuperan copias de seguridad.

## Desarrollo

Son archivos estáticos, sin dependencias. Para instalarla en un teléfono hay que servirla por HTTPS.

```bash
python3 -m http.server 8000
```

Pruebas: `node --test`. Al publicar cambios, sube `VERSION` en `sw.js`.
