import AdmZip from 'adm-zip';

export type Celda = string | number | null;

export interface Hoja {
  nombre: string;
  titulo?: string;
  columnas: { titulo: string; ancho?: number; importe?: boolean }[];
  filas: Celda[][];
  pie?: Celda[];
}

const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function letra(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Evita que un texto que empieza con =, +, - o @ se interprete como fórmula al abrir el archivo. */
function textoSeguro(t: string): string {
  return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
}

function celda(ref: string, valor: Celda, estilo: number): string {
  if (valor === null || valor === '') return `<c r="${ref}" s="${estilo}"/>`;
  if (typeof valor === 'number' && Number.isFinite(valor)) return `<c r="${ref}" s="${estilo}"><v>${valor}</v></c>`;
  return `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${escapar(textoSeguro(String(valor)))}</t></is></c>`;
}

function hojaXml(h: Hoja): string {
  const filas: string[] = [];
  let n = 1;
  if (h.titulo) {
    filas.push(`<row r="${n}">${celda(`A${n}`, h.titulo, 4)}</row>`);
    n += 2;
  }
  const filaCabecera = n;
  filas.push(`<row r="${n}">${h.columnas.map((c, i) => celda(`${letra(i)}${n}`, c.titulo, 1)).join('')}</row>`);
  n += 1;
  for (const f of h.filas) {
    filas.push(`<row r="${n}">${f.map((v, i) => celda(`${letra(i)}${n}`, v, h.columnas[i]?.importe ? 2 : 0)).join('')}</row>`);
    n += 1;
  }
  if (h.pie) filas.push(`<row r="${n}">${h.pie.map((v, i) => celda(`${letra(i)}${n}`, v, h.columnas[i]?.importe ? 3 : 5)).join('')}</row>`);
  const anchos = h.columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho ?? 14}" customWidth="1"/>`).join('');
  const ultima = letra(Math.max(0, h.columnas.length - 1));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${filaCabecera}" topLeftCell="A${filaCabecera + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${anchos}</cols>
<sheetData>${filas.join('')}</sheetData>
${h.filas.length ? `<autoFilter ref="A${filaCabecera}:${ultima}${filaCabecera + h.filas.length}"/>` : ''}
</worksheet>`;
}

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
<fonts count="3"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF174A6D"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="6">
<xf fontId="0"/>
<xf fontId="1" fillId="2" applyFont="1" applyFill="1"><alignment wrapText="1" vertical="center"/></xf>
<xf fontId="0" numFmtId="164" applyNumberFormat="1"/>
<xf fontId="2" numFmtId="164" applyNumberFormat="1" applyFont="1"/>
<xf fontId="2" applyFont="1"/>
<xf fontId="2" applyFont="1"/>
</cellXfs>
</styleSheet>`;

/** Libro de Excel (.xlsx) mínimo: varias hojas, cabecera fija con filtro, importes con dos decimales y fila de totales. */
export function libroXlsx(hojas: Hoja[]): Buffer {
  const zip = new AdmZip();
  const agregar = (ruta: string, texto: string) => zip.addFile(ruta, Buffer.from(texto, 'utf8'));
  const nombres = hojas.map((h, i) => escapar(h.nombre.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Hoja${i + 1}`));
  agregar('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
</Types>`);
  agregar('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`);
  agregar('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${nombres.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
</workbook>`);
  agregar('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`);
  agregar('xl/styles.xml', ESTILOS);
  hojas.forEach((h, i) => agregar(`xl/worksheets/sheet${i + 1}.xml`, hojaXml(h)));
  return zip.toBuffer();
}
