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
5. Las plantillas propias se guardan en la subcarpeta `plantillas/` como `nombre.template.json`. Si compartes la
   carpeta, todo el equipo ve las mismas plantillas. Sin carpeta, se guardan en el navegador.

## Funciones

- **Plantillas** (botón **+ Nuevo**): el proyecto puede empezar en blanco o desde una plantilla. Hay cinco incluidas:
  Plan de proyecto (Gantt por fases), Roadmap de producto, Sprints ágiles, Calendario de eventos y Lanzamiento de
  plataforma. Eliges la **fecha de inicio** y la plantilla se mueve a esa fecha: conserva las duraciones en días
  laborables, las dependencias y el estilo, y el avance empieza en 0 %.
  - **Guardar como plantilla** (junto al título del proyecto) guarda el estilo, los carriles y, si quieres, las tareas.
    Tus plantillas aparecen en la galería marcadas como *Mía* y se pueden borrar con ✕.
  - En la pestaña Estilo, **Aplicar estilo de plantilla** copia solo el aspecto de una plantilla (tema, tipografía,
    distribución, forma de los hitos…). No toca las fechas, las tareas ni el modo de programación.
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
  - Las dependencias que formarían un ciclo se rechazan.
  - **Programación con dependencias** (en Estilo):
    - **Automática** (por defecto): cada sucesora queda pegada a sus predecesoras y se adelanta o atrasa con ellas,
      como "lo antes posible" en MS Project. Si mueves a mano una sucesora, la app no la devuelve a su sitio: ajusta el
      desfase de su dependencia (lo verás en la columna Predecesoras, por ejemplo `10FC+3d`).
    - **Empujar sucesoras**: solo mueve hacia adelante las sucesoras que dejan de cumplir una dependencia.
    - **Manual**: no mueve nada. Las dependencias que no se cumplen se marcan con una flecha roja discontinua.
    - Al cambiar a Automática, la app pregunta si conservar las fechas actuales (la holgura pasa a desfase).
- **Calendario laboral** (pestaña Calendario):
  - Días laborables configurables (lunes a viernes por defecto) y lista de feriados.
  - La duración de las tareas y los desfases (`+2d`) se cuentan en días laborables. Una tarea reprogramada empieza
    en un día laborable y conserva su duración laboral (cruzar un fin de semana o un feriado la alarga en el calendario).
  - Agregar un feriado o cambiar los días laborables conserva la duración laboral de cada tarea.
  - Opción para sombrear en el diagrama los fines de semana y feriados.
- **Reordenar filas** de tareas y carriles arrastrando el asa ⠿.
- **Formas de hito**: rombo, círculo, cuadrado, triángulo, triángulo invertido, estrella, bandera, check y hexágono.
  Se elige por hito en la tabla (columna Color / forma). En Estilo se fijan la forma por defecto y el tamaño
  (pequeño, mediano, grande). Las flechas entran y salen de los hitos en vertical para no tachar sus etiquetas.
- **Temas** (Océano, Corporativo, Atardecer, Bosque, Oscuro), tipografía, forma de las barras, línea de **Hoy**.
- **Deshacer / Rehacer** (Ctrl+Z / Ctrl+Y). **Supr** borra el elemento seleccionado.
- **Importar** desde Excel (.xlsx), CSV o MS Project (.xml). Ver [Excel y MS Project](#excel-y-ms-project).
- **Exportar** a PowerPoint editable, Excel (.xlsx), MS Project (.xml), PNG (alta resolución), SVG (vectorial), CSV y JSON.
- **PowerPoint editable (.pptx)**: una diapositiva panorámica (16:9) donde cada barra, hito, texto y flecha es un
  objeto nativo de PowerPoint, no una imagen. Puedes cambiar colores, textos y posiciones directamente en PowerPoint.
  - Cada tarea o hito es un **grupo** (barra + nombre + fechas) que se mueve de una pieza; con doble clic editas una
    pieza suelta. Los nombres en el *Panel de selección* dicen qué es cada objeto (`Tarea: Prototipos · Diseño`,
    `Dependencia: Sprint 1 → Sprint 2 (Fin a comienzo)`).
  - Las dependencias son líneas con punta de flecha. Los fines de semana y feriados sombreados, la línea de Hoy, la
    escala y los carriles también son formas editables.
  - Si el diagrama es alto, la app lo ensancha para aprovechar la diapositiva. La letra usa la misma fuente del tema
    (Segoe UI, Georgia o Consolas).
  - Funciona sin internet: la librería PptxGenJS va incluida en `vendor/`.

## Excel y MS Project

### Importar

Botón **Importar** (arriba a la derecha). Acepta:

- **Excel (.xlsx)**: se lee directamente, sin convertir a CSV. Las fechas reales de Excel, los porcentajes y los textos
  funcionan. Si el libro tiene varias hojas, eliges cuál.
- **CSV** (`,` o `;`).
- **MS Project (.xml)**: en Project usa *Archivo → Guardar como → XML*. El formato `.mpp` es cerrado y no se puede
  leer desde el navegador.

Antes de importar se abre una pantalla con las **columnas** detectadas solas (en español o inglés: Nombre / Task Name,
Inicio / Comienzo / Start, Fin / Finish, Carril / Fase / Equipo, % completado, Predecesoras, ID…). Puedes cambiarlas,
elegir el **formato de fecha** (Mes/Día o Día/Mes; se detecta por las propias fechas) y ver una **vista previa**.
La fila de encabezados se busca sola aunque haya filas de título encima.

- Las predecesoras usan la sintaxis de MS Project: `3`, `5CC+2d`, `4FS+2 days`. Se refieren a la columna **ID** si
  existe y es numérica, o al número de fila de datos (la primera fila después del encabezado es la 1).
- Una fila sin fecha de fin (y sin columna Tipo) se importa como hito. También se reconocen las columnas
  `Tipo` (Tarea / Hito) y `Hito` (Sí / No).
- Desde MS Project: las **tareas resumen de primer nivel** (fases) se convierten en **carriles**, y sus tareas van en ese carril.
  Las tareas resumen de niveles inferiores no se dibujan, pero sus tareas sí. Se importan los hitos, el % completado,
  las dependencias (tipo y desfase) y el **calendario**: días laborables y excepciones no laborables (feriados).
- Destino: **proyecto nuevo** o **agregar al proyecto abierto**.

### Vincular y sincronizar

Con la casilla **Mantener vinculado** (marcada por defecto), el proyecto recuerda su archivo de origen:

- Una barra bajo el título muestra *Vinculado a plan.xlsx*. Cuando el archivo cambia, la barra lo avisa
  (*el archivo cambió*) y el botón pasa a **Revisar cambios**. La app lo comprueba al volver a la ventana y cada 15 segundos.
- **Revisar cambios / Sincronizar** muestra la lista antes de aplicar nada: tareas **nuevas**, **modificadas**
  (con el antes y el después: fechas, nombre, carril, avance), las que **ya no están** en el archivo (puedes
  quitarlas o dejarlas como elementos propios) y los cambios en **dependencias**.
- Al aplicar se conservan el diseño y los ajustes del timeline: colores propios, formas de hito, orden, estilo y
  los elementos que agregaste a mano. Las tareas nuevas se colocan detrás de la que las precede en el archivo.
- Cada elemento se reconoce por la columna **ID** (o el **UID** de MS Project). Si no hay ID, por el nombre. Si
  renumeras los ID, se intenta también por nombre.
- Los proyectos vinculados empiezan en programación **Manual**: las fechas vienen del archivo. Puedes cambiarla en Estilo.
- Dónde se busca el archivo: el que elegiste al importar (Chrome/Edge lo recuerdan; puede pedir permiso de lectura una
  vez por sesión) o, con carpeta conectada, un archivo con el mismo nombre en esa carpeta. Si no lo encuentra, te pide
  elegirlo. **Desvincular** quita el vínculo y deja los elementos.
- La sincronización es en un sentido: del archivo al timeline. Para llevar cambios del timeline a Excel o Project,
  exporta.

### Exportar

- **Excel (.xlsx)**: hoja *Tareas* con `#, Nombre, Tipo, Inicio, Fin, Duración (días), Carril, Progreso, Predecesoras,
  Color, Forma`. Las fechas son fechas reales de Excel, con encabezado fijo y filtros. Se puede volver a importar (y vincular).
- **MS Project (.xml)**: se abre en Project con *Archivo → Abrir*. Los carriles pasan a ser tareas resumen; las tareas
  llevan la duración en días laborables, el % completado, las dependencias con su tipo y desfase, y la restricción
  *No comenzar antes del* para conservar sus fechas. Incluye el calendario (días laborables y feriados).

## Formato del archivo

```json
{
  "app": "timeline-studio",
  "version": 1,
  "title": "Lanzamiento de plataforma",
  "subtitle": "Plan maestro",
  "settings": { "theme": "oceano", "scale": "auto", "layout": "gantt", "scheduleMode": "auto", "useWorkdays": true, "workdays": [1, 2, 3, 4, 5], "holidays": [] },
  "lanes": [ { "id": "a1", "name": "Diseño", "color": null } ],
  "items": [
    { "id": "t1", "type": "task", "name": "Prototipos", "start": "2027-01-04", "end": "2027-02-12", "lane": "a1", "progress": 30, "color": null },
    { "id": "m1", "type": "milestone", "name": "Go-live", "start": "2027-03-01", "end": "2027-03-01", "lane": "", "progress": 0, "color": null, "icon": "star" }
  ],
  "links": [
    { "id": "d1", "from": "t1", "to": "m1", "type": "FS", "lag": 0 }
  ]
}
```

En `links`, `type` es `FS` (fin a comienzo), `SS` (comienzo a comienzo), `FF` (fin a fin) o `SF` (comienzo a fin), y
`lag` son los días laborables de desfase (o días naturales si el calendario laboral está desactivado).

En `settings`: `scheduleMode` (`auto`, `push` u `off`), `useWorkdays`, `workdays` (0 = domingo … 6 = sábado) y
`holidays` (`[{ "date": "2027-01-06", "name": "Día de Reyes" }]`).

Un proyecto vinculado guarda además `source` (archivo, tipo `xlsx` / `csv` / `msp`, hoja, columnas elegidas y fecha de la
última sincronización), y cada elemento importado lleva `src`, su clave en el archivo (`id:12`, `uid:57` o `n:nombre`).

## Arquitectura del diagrama

```
proyecto (.timeline.json) ──► layoutChart()  ──► lista de figuras simples ──┬► renderSVG()      → pantalla, PNG, SVG
                                (posiciones)     (rect, texto, línea,          └► drawPptxSlide()  → PowerPoint editable
                                                  hito, polilínea…)
```

## Archivos

- `index.html`: estructura de la interfaz
- `styles.css`: estilos
- `interop.js`: Excel (.xlsx, lectura y escritura), MS Project XML, pantalla de importación, vínculo y sincronización
- `app.js`: lógica: almacenamiento, editor, dependencias, cálculo de posiciones (`layoutChart`), dibujo SVG (`renderSVG`), dibujo PowerPoint (`drawPptxSlide`), importar y exportar
- `start.bat` / `start.sh`: lanzadores con servidor local
- `vendor/`: librerías de terceros incluidas (PptxGenJS para PowerPoint, con JSZip, que también se usa para leer y escribir .xlsx), con sus licencias
