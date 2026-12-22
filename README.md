# Basket Reef

App para el celular que organiza partidos de basket por sede, equipos por liga y grupos de árbitros.

- **Partidos:** cada sede tiene su fecha, hora de inicio y partidos seguidos. Cada sede lleva uno o varios grupos de árbitros que se turnan (3 en cancha por defecto) y, si hace falta, una persona que anota.
- **Dictar o pegar:** lee mensajes de WhatsApp, respuestas de Meta AI, chats exportados (.txt) o dictado por voz.
- **Ligas:** temporada regular, tabla de posiciones y playoffs de 4, 8 o 12 equipos (con 12, del 5 al 12 juegan play-in).
- **Cambios:** en cada partido se intercambian equipos o encuentros completos y se anota el marcador.
- **Equipos** por liga y **Árbitros** con disponibilidad y días libres.

Los datos se guardan solo en el teléfono. En "Dictar o pegar" se pueden guardar y recuperar copias de seguridad.

## Desarrollo

Son archivos estáticos, sin dependencias. Para instalarla en un teléfono hay que servirla por HTTPS.

```bash
python3 -m http.server 8000
```

Pruebas: `node --test`. Al publicar cambios, sube `VERSION` en `sw.js`.
