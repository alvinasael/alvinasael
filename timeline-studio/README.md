# Timeline Studio

Aplicación local para crear **líneas de tiempo, diagramas de Gantt y roadmaps** con aspecto profesional.
Corre completamente en el navegador, sin servidor ni instalación, y guarda cada proyecto como un archivo
`.timeline.json` en una carpeta de tu computadora.

## Cómo abrirla

| Opción | Cómo |
|---|---|
| **Recomendada (Windows)** | Doble clic en `start.bat`. Abre `http://localhost:8765` en tu navegador (requiere Python). |
| **Mac / Linux** | `./start.sh` |
| **Sin Python** | Abre `index.html` directamente con **Chrome** o **Edge**. |

> La conexión a carpetas usa la *File System Access API*, disponible en **Chrome, Edge, Brave y Opera**.
> En Firefox y Safari la app funciona en modo **“Usar el navegador”** (los proyectos se guardan dentro del navegador
> y se pueden exportar a JSON).

## Cómo se guardan los proyectos

1. La primera vez eliges **“Conectar una carpeta”**. Puede ser local o sincronizada (OneDrive, Google Drive, Dropbox),
   así tus proyectos tienen respaldo y puedes compartirlos.
2. Cada proyecto es un archivo `nombre-del-proyecto.timeline.json` dentro de esa carpeta.
3. Los cambios se guardan automáticamente. Usa **Ctrl+S** para forzar el guardado.
4. La app recuerda la carpeta. Por seguridad, el navegador pide confirmar el acceso cada vez que vuelves a abrirla
   (botón **Reconectar**).

## Funciones

- **Tareas** (barras) e **hitos** (diamantes), con % de avance y color propio.
- **Carriles (swimlanes)** para agrupar por equipo, fase o responsable.
- **Hitos generales**: los hitos sin carril aparecen en una banda sobre la escala de tiempo.
- **Escala de tiempo** automática o fija (días, semanas, meses, trimestres, años), con rango opcional.
- **Distribución** Gantt (una tarea por fila) o compacta (estilo timeline).
- **Arrastrar en el diagrama**: mueve las barras o estira sus extremos para cambiar las fechas. Arrastra los hitos.
  Doble clic sobre un elemento para editar su nombre.
- **Dependencias entre tareas** (flechas):
  - En la tabla, columna **Predecesoras**, con la misma sintaxis que MS Project en español: `3` (fin a comienzo),
    `5CC` (comienzo a comienzo), `7FF` (fin a fin), `2CF` (comienzo a fin), con desfase opcional: `4FC+2d`, `6CC-1d`.
    Varias predecesoras se separan con comas: `3, 5CC+2d`.
  - En el diagrama: selecciona una tarea y arrastra el círculo ○ que aparece a su derecha hasta la tarea sucesora.
  - Clic sobre una flecha para seleccionarla y **Supr** para borrarla.
  - **Mover sucesoras automáticamente** (en Estilo, activado por defecto): al mover una tarea, sus sucesoras se
    desplazan en cadena para respetar las dependencias. Si lo desactivas, las dependencias que no se cumplen se
    marcan con una flecha roja discontinua.
  - Las dependencias que formarían un ciclo se rechazan.
- **Reordenar filas** de tareas y carriles arrastrando el asa ⠿.
- **Temas** (Océano, Corporativo, Atardecer, Bosque, Oscuro), tipografía, forma de las barras, línea de **Hoy**.
- **Deshacer / Rehacer** (Ctrl+Z / Ctrl+Y). **Supr** borra el elemento seleccionado.
- **Importar CSV** desde Excel. Columnas reconocidas, en español o inglés:
  `Nombre, Tipo, Inicio, Fin, Carril, Progreso, Predecesoras, Color`. Las predecesoras usan el número de fila de datos
  del CSV (la primera fila después del encabezado es la 1). Los separadores `,` y `;` funcionan, y las fechas pueden ir como
  `AAAA-MM-DD`, `M/D/AAAA` o número de serie de Excel. Una fila sin fecha de fin se importa como hito.
- **Exportar** a PNG (alta resolución, listo para PowerPoint), SVG (vectorial), CSV y JSON.

## Formato del archivo

```json
{
  "app": "timeline-studio",
  "version": 1,
  "title": "Lanzamiento de plataforma",
  "subtitle": "Plan maestro",
  "settings": { "theme": "oceano", "scale": "auto", "layout": "gantt", "showToday": true },
  "lanes": [ { "id": "a1", "name": "Diseño", "color": null } ],
  "items": [
    { "id": "t1", "type": "task", "name": "Prototipos", "start": "2027-01-04", "end": "2027-02-12", "lane": "a1", "progress": 30, "color": null },
    { "id": "m1", "type": "milestone", "name": "Go-live", "start": "2027-03-01", "end": "2027-03-01", "lane": "", "progress": 0, "color": null }
  ],
  "links": [
    { "id": "d1", "from": "t1", "to": "m1", "type": "FS", "lag": 0 }
  ]
}
```

En `links`, `type` es `FS` (fin a comienzo), `SS` (comienzo a comienzo), `FF` (fin a fin) o `SF` (comienzo a fin), y
`lag` son los días de desfase (calendario, no laborables).

## Arquitectura del diagrama

```
proyecto (.timeline.json) ──► layoutChart()  ──► lista de figuras simples ──► renderSVG()   → pantalla, PNG, SVG
                                (posiciones)     (rect, texto, línea,          (futuro) PPTX → PowerPoint editable
                                                  diamante, polilínea…)
```

## Archivos

- `index.html`: estructura de la interfaz
- `styles.css`: estilos
- `app.js`: lógica: almacenamiento, editor, dependencias, cálculo de posiciones (`layoutChart`), dibujo SVG (`renderSVG`), importar y exportar
- `start.bat` / `start.sh`: lanzadores con servidor local
