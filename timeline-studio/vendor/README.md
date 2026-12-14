# Librerías incluidas

Copias locales para que la app funcione sin internet. No se modifican.

| Archivo | Librería | Versión | Licencia | Origen |
|---|---|---|---|---|
| `pptxgen.bundle.js` | PptxGenJS (incluye JSZip 3.10.1) | 4.0.1 | MIT (`PptxGenJS-LICENSE.txt`); JSZip: MIT o GPLv3, a elección | paquete npm `pptxgenjs@4.0.1`, archivo `dist/pptxgen.bundle.js` |

La app carga `pptxgen.bundle.js` solo la primera vez que se exporta a PowerPoint o se lee o escribe un Excel (.xlsx); usa su JSZip para esos archivos.
Para actualizarla: `npm pack pptxgenjs@<versión>`, copiar `package/dist/pptxgen.bundle.js` aquí y probar la exportación.
