# Basket Reef

App para el celular que organiza partidos de basket por sede, equipos por liga y grupos de árbitros.

- **Partidos:** cada sede tiene su fecha, hora de inicio y partidos seguidos. Los árbitros se asignan por sede (3 por defecto).
- **Dictar o pegar:** lee mensajes de WhatsApp, respuestas de Meta AI, chats exportados (.txt) o dictado por voz.
- **Equipos** por liga y **Árbitros** con disponibilidad y días libres.

Los datos se guardan solo en el teléfono. En "Dictar o pegar" se pueden guardar y recuperar copias de seguridad.

## Desarrollo

Son archivos estáticos, sin dependencias. Para instalarla en un teléfono hay que servirla por HTTPS.

```bash
python3 -m http.server 8000
```

Pruebas: `node --test`. Al publicar cambios, sube `VERSION` en `sw.js`.
