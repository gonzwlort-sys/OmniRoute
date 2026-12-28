# Agente de contenido

Una app con aspecto de iPhone que propone ideas, escribe borradores con la voz de tu marca y espera
tu visto bueno. Es un proyecto aparte: usa OmniRoute por su API, así que actualizar OmniRoute no lo toca.

## Probarlo sin conectar nada

```bash
cd contrib/content-agent
npm install
npm run demo
```

Abre <http://localhost:20140>. Verás una panadería inventada; no llama a ningún modelo ni guarda nada.

## Usarlo de verdad

Necesitas OmniRoute encendido, con al menos un proveedor conectado y una clave de API creada en su panel.

```bash
OMNIROUTE_API_KEY="tu-clave" npm start
```

| Variable                 | Por defecto              | Para qué sirve                                       |
| ------------------------ | ------------------------ | ---------------------------------------------------- |
| `OMNIROUTE_URL`          | `http://localhost:20128` | Dónde está OmniRoute                                 |
| `OMNIROUTE_API_KEY`      | vacío                    | Clave de API de OmniRoute                            |
| `CONTENT_AGENT_HOST`     | `127.0.0.1`              | Red desde la que se puede abrir                      |
| `CONTENT_AGENT_PORT`     | `20140`                  | Puerto                                               |
| `CONTENT_AGENT_PASSWORD` | vacío                    | Contraseña; obligatoria si no es solo este ordenador |
| `CONTENT_AGENT_DATA_DIR` | `~/.content-agent`       | Carpeta con tu ficha, ideas y textos                 |

El modelo se cambia dentro de la app, en **Marca**. `auto` deja que OmniRoute elija.

### Ponerlo en el iPhone

1. Con el ordenador y el iPhone en la misma wifi de confianza, arranca así:

   ```bash
   CONTENT_AGENT_HOST=0.0.0.0 CONTENT_AGENT_PASSWORD="una-clave-larga" OMNIROUTE_API_KEY="tu-clave" npm start
   ```

2. En Safari abre `http://IP-DE-TU-ORDENADOR:20140` y escribe la contraseña.
3. Toca Compartir y luego **Añadir a pantalla de inicio**.

La conexión en casa va sin cifrar. No abras este puerto a internet: para usarlo desde fuera, ponlo
detrás de una VPN o de un proxy con HTTPS. El botón Compartir de iOS también necesita HTTPS; sin él
tienes Copiar texto.

## Cómo trabaja

1. **Ficha de marca.** Lo que más pesa son tus propios textos de ejemplo.
2. **Ideas.** Cinco por semana, con su motivo, mientras el agente esté encendido. No consulta internet
   y no debe afirmar que algo es tendencia.
3. **Borrador.** Un redactor escribe, un crítico lo puntúa y, si hace falta, se corrige una vez. Son dos
   o tres llamadas al modelo por pieza.
4. **Comprobaciones.** El programa, no el modelo, revisa el límite del canal, tus palabras prohibidas y
   los datos marcados como `[COMPLETAR]`. Si algo falla, no se puede aprobar.
5. **Tu visto bueno.** Apruebas, corriges o descartas. De ahí salen reglas que ves en **Marca** y puedes
   borrar.
6. **Publicar.** Lo haces tú: copias o compartes el texto aprobado. El agente no tiene acceso a tus redes.

Los modelos pueden equivocarse aunque se les pida no inventar datos. Lee cada pieza antes de aprobarla.

## Decisiones

- **Un canal cada vez y solo texto.** Se elige en la ficha. La imagen es una propuesta escrita. El vídeo
  y la publicación automática quedan para más adelante.
- **Un archivo JSON, sin base de datos.** Es para una persona; se guarda de forma atómica y, si se daña,
  el agente se niega a arrancar en vez de sobrescribirlo.
- **Una sola dependencia (`zod`)** y ningún paso de compilación.

## Pruebas

Desde la raíz del repositorio: `node --test tests/unit/content-agent/*.test.mjs`
