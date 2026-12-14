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
- **Temas** (Océano, Corporativo, Atardecer, Bosque, Oscuro), tipografía, forma de las barras, línea de **Hoy**.
- **Deshacer / Rehacer** (Ctrl+Z / Ctrl+Y). **Supr** borra el elemento seleccionado.
- **Importar CSV** desde Excel. Columnas reconocidas, en español o inglés:
  `Nombre, Tipo, Inicio, Fin, Carril, Progreso, Color`. Los separadores `,` y `;` funcionan, y las fechas pueden ir como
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
  ]
}
```

## Archivos

- `index.html`: estructura de la interfaz
- `styles.css`: estilos
- `app.js`: lógica: almacenamiento, editor, renderizado SVG, importar y exportar
- `start.bat` / `start.sh`: lanzadores con servidor local
