// ============================================================
//  Inventario ⇄ Excel — TVS Iztacalco
//
//  • Plantilla .xlsx: hoja «Inventario» (con formato: CODIGO como
//    texto, números, lista de categorías, encabezado fijo) y hoja
//    «Instrucciones». Sin filas de ejemplo que se importen por error.
//  • Descargar inventario: el inventario actual en el MISMO formato,
//    para editarlo en Excel y volver a cargarlo.
//  • Cargar Excel (.xlsx o .csv): lee archivos guardados por Excel,
//    Google Sheets o LibreOffice; muestra una revisión antes de guardar;
//    actualiza por CODIGO (sin duplicar), crea los nuevos y no toca las
//    filas sin cambios ni los datos que el archivo no trae.
//
//  index.html llama a window.TVS_Excel desde el módulo Inventario.
// ============================================================
(function () {
  "use strict";

  var CATEGORIAS = ["motos", "refacciones", "accesorios", "cascos", "lubricantes"];
  var FILAS_VALIDACION = 20000;
  var MAX_FILAS = 10000;

  // Columnas de la hoja «Inventario». Las 5 primeras son el formato de siempre.
  var COLUMNAS = [
    { h: "CONCEPTO PRODUCTO", campo: "nombre", tipo: "texto", req: true, ancho: 44 },
    { h: "CODIGO", campo: "sku", tipo: "texto", req: true, ancho: 22 },
    { h: "PIEZAS", campo: "stock", tipo: "entero", req: true, ancho: 10 },
    { h: "UBICACIÓN", campo: "ubicacion", tipo: "texto", req: true, ancho: 15 },
    { h: "MONTO PUBLICO", campo: "precio", tipo: "dinero", req: true, ancho: 17 },
    { h: "CATEGORÍA", campo: "categoria", tipo: "texto", req: false, ancho: 15 },
    { h: "COSTO", campo: "costo", tipo: "dinero", req: false, ancho: 14 },
    { h: "STOCK MÍNIMO", campo: "stockMin", tipo: "entero", req: false, ancho: 14 },
    { h: "PROVEEDOR", campo: "proveedor", tipo: "texto", req: false, ancho: 24 }
  ];
  var ETIQUETA = {
    nombre: "CONCEPTO", sku: "CODIGO", stock: "PIEZAS", ubicacion: "UBICACIÓN", precio: "MONTO",
    categoria: "CATEGORÍA", costo: "COSTO", stockMin: "STOCK MÍN.", proveedor: "PROVEEDOR"
  };
  // Nombres de encabezado aceptados (sin acentos, minúsculas).
  var SINONIMOS = {
    nombre: ["concepto producto", "concepto", "producto", "nombre", "descripcion", "nombre del producto", "articulo"],
    sku: ["codigo", "sku", "clave", "codigo producto", "no. parte", "numero de parte"],
    stock: ["piezas", "existencia", "existencias", "cantidad", "stock", "inventario"],
    ubicacion: ["ubicacion", "location", "lugar", "almacen"],
    precio: ["monto publico", "precio publico", "monto", "precio", "precio venta", "precio de venta"],
    categoria: ["categoria", "tipo"],
    costo: ["costo", "precio compra", "costo unitario", "precio de compra"],
    stockMin: ["stock minimo", "minimo", "stock min", "existencia minima"],
    proveedor: ["proveedor"]
  };

  // ---------------- utilidades ----------------
  function tvs() { return window.__TVS || {}; }
  function api(accion, args) { return window.TVS_API(accion, args); }
  function sinAcentos(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function normEncabezado(h) {
    return sinAcentos(h).replace(/\(.*?\)/g, " ").replace(/[*:_\-]/g, " ").replace(/\s+/g, " ").trim();
  }
  function hoy() { return new Date().toISOString().slice(0, 10); }
  function dinero(n) {
    return "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function avisar(ctx, texto, ms) {
    if (!ctx || !ctx.toast) return;
    ctx.toast(texto);
    setTimeout(function () { ctx.toast(null); }, ms || 3500);
  }
  function auditar(ctx, accion, detalle) {
    try { if (ctx && ctx.audit) ctx.audit(accion, detalle, "inventario"); } catch (e) { /* no bloquear */ }
  }

  // ---------------- números ----------------
  // Convierte "1,250.50", "$1 250", "1.250,50", "280", "2.8E2" → número. null si no es número.
  function aNumero(texto) {
    var s = String(texto == null ? "" : texto).trim();
    if (!s) return null;
    s = s.replace(/[  \s]/g, "").replace(/\$/g, "")
      .replace(/(mxn|pesos|piezas|pzas|pza|pz|unidades|uds|und)\.?$/i, "");
    if (/^[-+]?\d+(\.\d+)?e[-+]?\d+$/i.test(s)) return Number(s);
    if (!/^[-+]?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
    var coma = s.lastIndexOf(","), punto = s.lastIndexOf(".");
    if (coma !== -1 && punto !== -1) {
      s = coma > punto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    } else if (coma !== -1) {
      var partes = s.split(",");
      s = partes.length === 2 && partes[1].length > 0 && partes[1].length <= 2 ? partes[0] + "." + partes[1] : s.replace(/,/g, "");
    } else if ((s.match(/\./g) || []).length > 1) {
      s = s.replace(/\./g, "");
    }
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function leerDinero(texto) {
    var n = aNumero(texto);
    if (n === null) return { error: "no es un número" };
    if (n < 0) return { error: "no puede ser negativo" };
    return { valor: Math.round(n * 100) / 100 };
  }
  function leerEntero(texto) {
    var n = aNumero(texto);
    if (n === null) return { error: "no es un número" };
    if (n < 0) return { error: "no puede ser negativo" };
    var r = Math.round(n);
    return { valor: r, redondeado: Math.abs(r - n) > 1e-9 };
  }
  // Valor numérico de una celda de Excel sin "ruido" de punto flotante ni notación científica.
  function numeroCelda(v) {
    var n = Number(v);
    if (!isFinite(n)) return String(v);
    if (Number.isInteger(n)) return Math.abs(n) < 1e21 ? n.toLocaleString("en-US", { useGrouping: false }) : String(n);
    return String(parseFloat(n.toPrecision(15)));
  }
  function normCategoria(c) {
    var s = sinAcentos(c).trim();
    if (!s) return "";
    if (s.indexOf("moto") === 0) return "motos";
    if (s.indexOf("refac") === 0) return "refacciones";
    if (s.indexOf("acces") === 0) return "accesorios";
    if (s.indexOf("casco") === 0) return "cascos";
    if (s.indexOf("lubric") === 0 || s.indexOf("aceite") === 0) return "lubricantes";
    return null;
  }

  // ================================================================
  //  ZIP (escritura y lectura)
  // ================================================================
  var TABLA_CRC = (function () {
    var t = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[i] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = -1;
    for (var i = 0; i < bytes.length; i++) c = (c >>> 8) ^ TABLA_CRC[(c ^ bytes[i]) & 255];
    return (c ^ -1) >>> 0;
  }
  async function comprimir(bytes) {
    if (typeof CompressionStream === "undefined") return null;
    try {
      var flujo = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(flujo).arrayBuffer());
    } catch (e) { return null; }
  }
  async function descomprimir(bytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Este navegador no puede abrir .xlsx; usa Chrome, Edge o Firefox actualizados, o guarda el archivo como .csv");
    }
    var flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(flujo).arrayBuffer());
  }
  function fechaDos(d) {
    return {
      hora: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
      fecha: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
    };
  }
  async function crearZip(archivos) {
    var te = new TextEncoder(), dos = fechaDos(new Date());
    var locales = [], centrales = [], offset = 0;
    for (var i = 0; i < archivos.length; i++) {
      var nombre = te.encode(archivos[i].nombre);
      var datos = typeof archivos[i].datos === "string" ? te.encode(archivos[i].datos) : archivos[i].datos;
      var crc = crc32(datos);
      var comp = await comprimir(datos);
      var metodo = comp && comp.length < datos.length ? 8 : 0;
      var cuerpo = metodo === 8 ? comp : datos;

      var lh = new Uint8Array(30 + nombre.length), lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, metodo, true); lv.setUint16(10, dos.hora, true); lv.setUint16(12, dos.fecha, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, cuerpo.length, true); lv.setUint32(22, datos.length, true);
      lv.setUint16(26, nombre.length, true); lv.setUint16(28, 0, true); lh.set(nombre, 30);

      var ch = new Uint8Array(46 + nombre.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, metodo, true); cv.setUint16(12, dos.hora, true);
      cv.setUint16(14, dos.fecha, true); cv.setUint32(16, crc, true); cv.setUint32(20, cuerpo.length, true);
      cv.setUint32(24, datos.length, true); cv.setUint16(28, nombre.length, true); cv.setUint32(42, offset, true);
      ch.set(nombre, 46);

      locales.push(lh, cuerpo); centrales.push(ch);
      offset += lh.length + cuerpo.length;
    }
    var tamCentral = centrales.reduce(function (a, b) { return a + b.length; }, 0);
    var fin = new Uint8Array(22), fv = new DataView(fin.buffer);
    fv.setUint32(0, 0x06054b50, true); fv.setUint16(8, archivos.length, true); fv.setUint16(10, archivos.length, true);
    fv.setUint32(12, tamCentral, true); fv.setUint32(16, offset, true);
    return new Blob(locales.concat(centrales, [fin]), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  async function abrirZip(buffer) {
    var u8 = new Uint8Array(buffer), dv = new DataView(buffer), eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd === -1) throw new Error("El archivo no es un .xlsx válido (¿es un .xls antiguo? Ábrelo en Excel y guárdalo como «Libro de Excel (.xlsx)»)");
    var total = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true);
    var td = new TextDecoder(), entradas = {};
    for (var n = 0; n < total; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var metodo = dv.getUint16(p + 10, true), tamComp = dv.getUint32(p + 20, true);
      var largoNombre = dv.getUint16(p + 28, true), largoExtra = dv.getUint16(p + 30, true), largoComent = dv.getUint16(p + 32, true);
      var offLocal = dv.getUint32(p + 42, true);
      var nombre = td.decode(u8.subarray(p + 46, p + 46 + largoNombre)).replace(/\\/g, "/");
      entradas[nombre.toLowerCase()] = { nombre: nombre, metodo: metodo, tamComp: tamComp, offLocal: offLocal };
      p += 46 + largoNombre + largoExtra + largoComent;
    }
    async function leer(nombre) {
      var e = entradas[String(nombre).replace(/^\//, "").toLowerCase()];
      if (!e) return null;
      if (dv.getUint32(e.offLocal, true) !== 0x04034b50) return null;
      var ini = e.offLocal + 30 + dv.getUint16(e.offLocal + 26, true) + dv.getUint16(e.offLocal + 28, true);
      var datos = u8.subarray(ini, ini + e.tamComp);
      if (e.metodo === 0) return td.decode(datos);
      if (e.metodo === 8) return td.decode(await descomprimir(datos));
      throw new Error("Compresión no soportada en " + e.nombre);
    }
    return { leer: leer, nombres: Object.keys(entradas).map(function (k) { return entradas[k].nombre; }) };
  }

  // ================================================================
  //  Escritura del .xlsx
  // ================================================================
  function x(s) {
    // deno-lint-ignore no-control-regex
    return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function letra(i) {
    var s = ""; i += 1;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  var NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  var NSR = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  // Índices de estilo (cellXfs)
  var E_ENC = 1, E_ENC_OPC = 2, E_TEXTO = 3, E_ENTERO = 4, E_DINERO = 5,
    E_TITULO = 6, E_SECCION = 7, E_PARRAFO = 8, E_TABLA_ENC = 9, E_TABLA = 10, E_NOTA = 11;

  var ESTILOS = XML + '<styleSheet xmlns="' + NS + '">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts>' +
    '<fonts count="5">' +
    '<font><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="16"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><i/><sz val="10"/><color rgb="FF595959"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="12"/><color rgb="FF7F6000"/><name val="Calibri"/><family val="2"/></font>' +
    '</fonts>' +
    '<fills count="5">' +
    '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFC9A227"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right>' +
    '<top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="12">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="49" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  function nuevoLibro() {
    var cadenas = [], indice = new Map();
    function cad(s) {
      s = String(s);
      if (!indice.has(s)) { indice.set(s, cadenas.length); cadenas.push(s); }
      return indice.get(s);
    }
    function celdaTexto(ref, valor, estilo) {
      if (valor == null || String(valor) === "") return estilo ? '<c r="' + ref + '" s="' + estilo + '"/>' : "";
      return '<c r="' + ref + '" s="' + (estilo || 0) + '" t="s"><v>' + cad(valor) + "</v></c>";
    }
    function celdaNumero(ref, valor, estilo) {
      var n = Number(valor);
      if (valor === "" || valor == null || !isFinite(n)) return "";
      return '<c r="' + ref + '" s="' + (estilo || 0) + '"><v>' + n + "</v></c>";
    }
    function sst() {
      return XML + '<sst xmlns="' + NS + '" count="' + cadenas.length + '" uniqueCount="' + cadenas.length + '">' +
        cadenas.map(function (s) { return '<si><t xml:space="preserve">' + x(s) + "</t></si>"; }).join("") + "</sst>";
    }
    return { celdaTexto: celdaTexto, celdaNumero: celdaNumero, sst: sst };
  }

  function hojaInventario(libro, productos) {
    var ultima = letra(COLUMNAS.length - 1);
    var filas = [];
    var enc = '<row r="1" ht="32" customHeight="1">' + COLUMNAS.map(function (c, i) {
      return libro.celdaTexto(letra(i) + "1", c.h, c.req ? E_ENC : E_ENC_OPC);
    }).join("") + "</row>";
    filas.push(enc);
    productos.forEach(function (p, idx) {
      var r = idx + 2, v = p.value || {};
      var celdas = COLUMNAS.map(function (c, i) {
        var ref = letra(i) + r, val = v[c.campo];
        if (c.tipo === "texto") return libro.celdaTexto(ref, val == null ? "" : String(val).trim(), E_TEXTO);
        return libro.celdaNumero(ref, val, c.tipo === "entero" ? E_ENTERO : E_DINERO);
      }).join("");
      filas.push('<row r="' + r + '">' + celdas + "</row>");
    });
    var ultimaFila = Math.max(productos.length + 1, 2);
    var cols = "<cols>" + COLUMNAS.map(function (c, i) {
      var estilo = c.tipo === "texto" ? E_TEXTO : c.tipo === "entero" ? E_ENTERO : E_DINERO;
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + c.ancho + '" style="' + estilo + '" customWidth="1"/>';
    }).join("") + "</cols>";
    var colDe = function (campo) {
      for (var i = 0; i < COLUMNAS.length; i++) if (COLUMNAS[i].campo === campo) return letra(i);
      return "A";
    };
    var rango = function (campo) { return colDe(campo) + "2:" + colDe(campo) + FILAS_VALIDACION; };
    function valNum(campo, tipo, titulo, msg) {
      return '<dataValidation type="' + tipo + '" operator="greaterThanOrEqual" allowBlank="1" showErrorMessage="1" errorTitle="' + x(titulo) +
        '" error="' + x(msg) + '" sqref="' + rango(campo) + '"><formula1>0</formula1></dataValidation>';
    }
    var validaciones = '<dataValidations count="5">' +
      valNum("stock", "whole", "PIEZAS", "Escribe un número entero de piezas (0 o más).") +
      valNum("precio", "decimal", "MONTO PUBLICO", "Escribe el precio al público, solo el número (0 o más).") +
      valNum("costo", "decimal", "COSTO", "Escribe el costo, solo el número (0 o más).") +
      valNum("stockMin", "whole", "STOCK MÍNIMO", "Escribe un número entero (0 o más).") +
      '<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="CATEGORÍA" error="Elige una opción de la lista: ' +
      CATEGORIAS.join(", ") + '." sqref="' + rango("categoria") + '"><formula1>"' + CATEGORIAS.join(",") + '"</formula1></dataValidation>' +
      "</dataValidations>";
    return XML + '<worksheet xmlns="' + NS + '" xmlns:r="' + NSR + '">' +
      '<sheetPr><tabColor rgb="FFC9A227"/><pageSetUpPr fitToPage="1"/></sheetPr>' +
      '<dimension ref="A1:' + ultima + ultimaFila + '"/>' +
      '<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' + cols +
      "<sheetData>" + filas.join("") + "</sheetData>" +
      '<autoFilter ref="A1:' + ultima + ultimaFila + '"/>' +
      validaciones +
      '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
      "</worksheet>";
  }

  function hojaInstrucciones(libro, info) {
    var filas = [], merges = [], r = 0;
    function alto(texto, anchoCar) { return Math.max(15, Math.ceil(String(texto).length / anchoCar) * 15); }
    function parrafo(texto, estilo, ht) {
      r++;
      merges.push("A" + r + ":D" + r);
      filas.push('<row r="' + r + '" ht="' + (ht || alto(texto, 140)) + '" customHeight="1">' + libro.celdaTexto("A" + r, texto, estilo) + "</row>");
    }
    function vacio() { r++; }
    function filaTabla(celdas, estilo) {
      r++;
      var h = Math.max.apply(null, celdas.map(function (t, i) { return alto(t, [20, 12, 68, 26][i]); }));
      filas.push('<row r="' + r + '" ht="' + h + '" customHeight="1">' + celdas.map(function (t, i) {
        return libro.celdaTexto(letra(i) + r, t, estilo);
      }).join("") + "</row>");
    }

    parrafo("Plantilla de inventario — TVS Iztacalco", E_TITULO, 24);
    parrafo(info, E_NOTA, 15);
    vacio();
    parrafo("CÓMO USARLA", E_SECCION, 18);
    parrafo("1. Llena o edita la hoja «Inventario»: una fila por producto. No cambies los títulos de la fila 1 ni agregues filas arriba de ellos.", E_PARRAFO);
    parrafo("2. Guarda el archivo como «Libro de Excel (.xlsx)». También se acepta .csv (separado por comas o por punto y coma).", E_PARRAFO);
    parrafo("3. En el sistema entra a Inventario Refacciones → «Cargar Excel» y elige el archivo. Antes de guardar verás un resumen con lo que se va a crear y actualizar; confirma para aplicarlo.", E_PARRAFO);
    parrafo("4. El CODIGO es la llave: si ya existe en el sistema se actualiza ese producto; si no existe, se crea uno nuevo. Las filas iguales a lo que ya hay no se tocan.", E_PARRAFO);
    parrafo("5. Puedes volver a cargar el mismo archivo las veces que quieras: no se duplican productos.", E_PARRAFO);
    vacio();
    parrafo("COLUMNAS", E_SECCION, 18);
    filaTabla(["Columna", "¿Obligatoria?", "Qué escribir", "Ejemplo"], E_TABLA_ENC);
    filaTabla(["CONCEPTO PRODUCTO", "Sí", "Nombre del producto como lo verán los vendedores.", "Balata delantera Apache 160"], E_TABLA);
    filaTabla(["CODIGO", "Sí", "Código único del producto. Se guarda tal cual (solo se quitan espacios al inicio y al final). No repitas códigos.", "APCH-BAL-001"], E_TABLA);
    filaTabla(["PIEZAS", "Sí", "Existencia actual, número entero (0 o más). Si la dejas vacía en un producto que ya existe, se conserva la existencia actual.", "12"], E_TABLA);
    filaTabla(["UBICACIÓN", "Sí", "Lugar en el almacén. Vacía: se conserva la actual (o queda «SIN-UBI» si el producto es nuevo).", "A1-EST2"], E_TABLA);
    filaTabla(["MONTO PUBLICO", "Sí", "Precio de venta al público, solo el número (sin $). Vacío en un producto existente: se conserva el actual.", "280"], E_TABLA);
    filaTabla(["CATEGORÍA", "Opcional", "Una de: " + CATEGORIAS.join(", ") + ". Vacía: refacciones si es nuevo, o la actual.", "refacciones"], E_TABLA);
    filaTabla(["COSTO", "Opcional", "Costo de compra. Vacío: 65 % del monto público si es nuevo, o el actual.", "182"], E_TABLA);
    filaTabla(["STOCK MÍNIMO", "Opcional", "Piezas mínimas antes de que el sistema avise. Vacío: 5 si es nuevo, o el actual.", "5"], E_TABLA);
    filaTabla(["PROVEEDOR", "Opcional", "Nombre del proveedor.", "TVS Motor"], E_TABLA);
    vacio();
    parrafo("IMPORTANTE", E_SECCION, 18);
    parrafo("• La columna CODIGO tiene formato de texto para que Excel no quite ceros a la izquierda ni convierta códigos en fechas o números.", E_PARRAFO);
    parrafo("• Las filas totalmente vacías se ignoran. Las filas con errores se muestran al revisar el archivo y no se cargan; las demás sí.", E_PARRAFO);
    parrafo("• Esta hoja «Instrucciones» se ignora al cargar el archivo, igual que cualquier otra hoja que no tenga los títulos CONCEPTO PRODUCTO y CODIGO.", E_PARRAFO);
    parrafo("• Solo el Administrador puede cargar el archivo. Cada carga queda registrada en Reportes / Auditoría.", E_PARRAFO);

    return XML + '<worksheet xmlns="' + NS + '" xmlns:r="' + NSR + '">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      '<dimension ref="A1:D' + r + '"/>' +
      '<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      '<cols><col min="1" max="1" width="22" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/>' +
      '<col min="3" max="3" width="70" customWidth="1"/><col min="4" max="4" width="28" customWidth="1"/></cols>' +
      "<sheetData>" + filas.join("") + "</sheetData>" +
      '<mergeCells count="' + merges.length + '">' + merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join("") + "</mergeCells>" +
      '<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
      "</worksheet>";
  }

  async function construirXlsx(productos, info) {
    var libro = nuevoLibro();
    var h1 = hojaInventario(libro, productos);
    var h2 = hojaInstrucciones(libro, info);
    var ultimaFila = Math.max(productos.length + 1, 2);
    var ahora = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    var CT = "application/vnd.openxmlformats-officedocument.";
    return crearZip([
      { nombre: "[Content_Types].xml", datos: XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="' + CT + 'spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + CT + 'spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="' + CT + 'spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="' + CT + 'spreadsheetml.styles+xml"/>' +
        '<Override PartName="/xl/sharedStrings.xml" ContentType="' + CT + 'spreadsheetml.sharedStrings+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        '<Override PartName="/docProps/app.xml" ContentType="' + CT + 'extended-properties+xml"/>' +
        "</Types>" },
      { nombre: "_rels/.rels", datos: XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + NSR + '/officeDocument" Target="xl/workbook.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '<Relationship Id="rId3" Type="' + NSR + '/extended-properties" Target="docProps/app.xml"/>' +
        "</Relationships>" },
      { nombre: "docProps/core.xml", datos: XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
        'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" ' +
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Inventario TVS Iztacalco</dc:title><dc:creator>TVS Iztacalco ERP</dc:creator>' +
        '<dcterms:created xsi:type="dcterms:W3CDTF">' + ahora + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + ahora + "</dcterms:modified></cp:coreProperties>" },
      { nombre: "docProps/app.xml", datos: XML + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
        'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>TVS Iztacalco ERP</Application></Properties>' },
      { nombre: "xl/workbook.xml", datos: XML + '<workbook xmlns="' + NS + '" xmlns:r="' + NSR + '">' +
        '<bookViews><workbookView activeTab="0"/></bookViews>' +
        '<sheets><sheet name="Inventario" sheetId="1" r:id="rId1"/><sheet name="Instrucciones" sheetId="2" r:id="rId2"/></sheets>' +
        '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Inventario!$A$1:$' +
        letra(COLUMNAS.length - 1) + "$" + ultimaFila + "</definedName>" +
        '<definedName name="_xlnm.Print_Titles" localSheetId="0">Inventario!$1:$1</definedName></definedNames></workbook>' },
      { nombre: "xl/_rels/workbook.xml.rels", datos: XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + NSR + '/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="' + NSR + '/worksheet" Target="worksheets/sheet2.xml"/>' +
        '<Relationship Id="rId3" Type="' + NSR + '/styles" Target="styles.xml"/>' +
        '<Relationship Id="rId4" Type="' + NSR + '/sharedStrings" Target="sharedStrings.xml"/>' +
        "</Relationships>" },
      { nombre: "xl/styles.xml", datos: ESTILOS },
      { nombre: "xl/worksheets/sheet1.xml", datos: h1 },
      { nombre: "xl/worksheets/sheet2.xml", datos: h2 },
      { nombre: "xl/sharedStrings.xml", datos: libro.sst() }
    ]);
  }

  function bajar(blob, nombre) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = nombre; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function ordenar(productos) {
    return (productos || []).slice().sort(function (a, b) {
      var ca = CATEGORIAS.indexOf(a.value.categoria), cb = CATEGORIAS.indexOf(b.value.categoria);
      if (ca !== cb) return (ca === -1 ? 99 : ca) - (cb === -1 ? 99 : cb);
      return String(a.value.nombre || "").localeCompare(String(b.value.nombre || ""), "es");
    });
  }

  async function descargarPlantilla(ctx) {
    try {
      var u = (ctx && ctx.usuario) || {};
      var blob = await construirXlsx([], "Plantilla vacía generada el " + hoy() + " por @" + (u.username || "") + ". Escribe tus productos en la hoja «Inventario».");
      bajar(blob, "plantilla_inventario_TVS.xlsx");
      auditar(ctx, "Descargar plantilla Excel", "@" + (u.username || "") + " descargó la plantilla vacía de inventario (.xlsx)");
      avisar(ctx, "Plantilla descargada: llénala en la hoja «Inventario» y cárgala con «Cargar Excel»");
    } catch (e) {
      avisar(ctx, "No se pudo generar la plantilla: " + e.message, 6000);
    }
  }

  async function descargarInventario(ctx) {
    try {
      var u = (ctx && ctx.usuario) || {};
      var lista = ordenar(ctx && ctx.productos);
      if (!lista.length) { avisar(ctx, "El inventario está vacío; descarga la plantilla"); return; }
      var blob = await construirXlsx(lista, "Inventario actual (" + lista.length + " productos) descargado el " + hoy() + " por @" + (u.username || "") +
        ". Edítalo y vuelve a cargarlo con «Cargar Excel»: solo se guardan los cambios.");
      bajar(blob, "inventario_TVS_" + hoy() + ".xlsx");
      auditar(ctx, "Descargar inventario Excel", "@" + (u.username || "") + " descargó el inventario (" + lista.length + " productos) en Excel para editar");
      avisar(ctx, "Inventario descargado (" + lista.length + " productos). Edítalo y vuelve a cargarlo");
    } catch (e) {
      avisar(ctx, "No se pudo generar el Excel: " + e.message, 6000);
    }
  }

  // ================================================================
  //  Lectura (.xlsx y .csv)
  // ================================================================
  function decodificar(s) {
    return String(s)
      .replace(/_x([0-9a-fA-F]{4})_/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(parseInt(d, 10)); })
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  }
  function textoRico(xml) {
    // Une todos los <t> (texto con formato) e ignora la guía fonética <rPh>.
    var limpio = String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
    var re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, m, out = "";
    while ((m = re.exec(limpio)) !== null) out += m[1];
    return decodificar(out);
  }
  function indiceColumna(letras) {
    var n = 0;
    for (var i = 0; i < letras.length; i++) n = n * 26 + (letras.charCodeAt(i) - 64);
    return n - 1;
  }
  function leerHojaXml(xml, compartidas) {
    var datos = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml);
    if (!datos) return [];
    var filas = [], reFila = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, mf, siguiente = 1;
    while ((mf = reFila.exec(datos[1])) !== null) {
      var rAttr = /\br="(\d+)"/.exec(mf[1]);
      var numero = rAttr ? parseInt(rAttr[1], 10) : siguiente;
      siguiente = numero + 1;
      if (!mf[2]) continue;
      var celdas = [], reCelda = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, mc, col = 0;
      while ((mc = reCelda.exec(mf[2])) !== null) {
        var attrs = mc[1], contenido = mc[2] || "";
        var ref = /\br="([A-Z]+)\d*"/.exec(attrs);
        col = ref ? indiceColumna(ref[1]) : col;
        var tipo = (/\bt="([^"]*)"/.exec(attrs) || [])[1] || "n";
        var valor = "";
        if (tipo === "inlineStr") {
          var is = /<is>([\s\S]*?)<\/is>/.exec(contenido);
          valor = is ? textoRico(is[1]) : "";
        } else {
          var v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(contenido);
          var crudo = v ? decodificar(v[1]) : "";
          if (tipo === "s") valor = compartidas[parseInt(crudo, 10)] || "";
          else if (tipo === "b") valor = crudo === "1" ? "VERDADERO" : crudo === "0" ? "FALSO" : crudo;
          else if (tipo === "e") valor = "";
          else if (tipo === "str" || tipo === "d") valor = crudo;
          else valor = crudo === "" ? "" : numeroCelda(crudo);
        }
        celdas[col] = String(valor).trim();
        col++;
      }
      for (var i = 0; i < celdas.length; i++) if (celdas[i] === undefined) celdas[i] = "";
      if (celdas.some(function (c) { return c !== ""; })) filas.push({ n: numero, c: celdas });
    }
    return filas;
  }

  async function leerXlsx(buffer) {
    var zip = await abrirZip(buffer);
    var compartidas = [];
    var sst = await zip.leer("xl/sharedStrings.xml");
    if (sst) {
      var reSi = /<si>([\s\S]*?)<\/si>|<si\/>/g, m;
      while ((m = reSi.exec(sst)) !== null) compartidas.push(m[1] ? textoRico(m[1]) : "");
    }
    var hojas = [];
    var wb = await zip.leer("xl/workbook.xml");
    var rels = await zip.leer("xl/_rels/workbook.xml.rels");
    if (wb && rels) {
      var destinos = {}, reRel = /<Relationship\b([^>]*)\/?>/g, mr;
      while ((mr = reRel.exec(rels)) !== null) {
        var id = (/\bId="([^"]+)"/.exec(mr[1]) || [])[1], target = (/\bTarget="([^"]+)"/.exec(mr[1]) || [])[1];
        if (id && target) destinos[id] = target.charAt(0) === "/" ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
      }
      var reHoja = /<sheet\b([^>]*)\/?>/g, mh;
      while ((mh = reHoja.exec(wb)) !== null) {
        var nombre = decodificar((/\bname="([^"]*)"/.exec(mh[1]) || [])[1] || "Hoja");
        var rid = (/\b(?:[\w]+:)?id="([^"]+)"/.exec(mh[1].replace(/\bsheetId="[^"]*"/, "")) || [])[1];
        if (rid && destinos[rid]) hojas.push({ nombre: nombre, ruta: destinos[rid] });
      }
    }
    if (!hojas.length) {
      zip.nombres.filter(function (n) { return /^xl\/worksheets\/[^/]+\.xml$/i.test(n); }).sort()
        .forEach(function (n, i) { hojas.push({ nombre: "Hoja " + (i + 1), ruta: n }); });
    }
    if (!hojas.length) throw new Error("El archivo no tiene hojas de cálculo");
    var salida = [];
    for (var i = 0; i < hojas.length; i++) {
      var xml = await zip.leer(hojas[i].ruta);
      if (xml) salida.push({ nombre: hojas[i].nombre, filas: leerHojaXml(xml, compartidas) });
    }
    return salida;
  }

  function decodificarCsv(buffer) {
    var bytes = new Uint8Array(buffer), texto;
    try { texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch (e) { texto = new TextDecoder("windows-1252").decode(bytes); }
    return texto.replace(/^﻿/, "");
  }
  function leerCsv(texto) {
    var primera = texto.split(/\r?\n/).find(function (l) { return l.trim() !== ""; }) || "";
    var cuenta = function (sep) { var n = 0, dentro = false; for (var i = 0; i < primera.length; i++) { var ch = primera[i]; if (ch === '"') dentro = !dentro; else if (ch === sep && !dentro) n++; } return n; };
    var sep = [";", ",", "\t"].sort(function (a, b) { return cuenta(b) - cuenta(a); })[0];
    var filas = [], fila = [], campo = "", dentro = false, numero = 1, inicioFila = 1;
    function cerrarFila() {
      fila.push(campo.trim()); campo = "";
      if (fila.some(function (c) { return c !== ""; })) filas.push({ n: inicioFila, c: fila });
      fila = [];
    }
    for (var i = 0; i < texto.length; i++) {
      var ch = texto[i];
      if (dentro) {
        if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else dentro = false; }
        else { if (ch === "\n") numero++; campo += ch; }
      } else if (ch === '"' && campo.trim() === "") { campo = ""; dentro = true; }
      else if (ch === sep) { fila.push(campo.trim()); campo = ""; }
      else if (ch === "\r") { /* ignorar */ }
      else if (ch === "\n") { cerrarFila(); numero++; inicioFila = numero; }
      else campo += ch;
    }
    if (campo !== "" || fila.length) cerrarFila();
    return [{ nombre: "CSV", filas: filas }];
  }

  async function leerArchivo(archivo) {
    var nombre = String(archivo.name || "").toLowerCase();
    var buffer = await archivo.arrayBuffer();
    var u8 = new Uint8Array(buffer.slice(0, 8));
    var esZip = u8[0] === 0x50 && u8[1] === 0x4b;
    var esOle = u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0;
    if (esOle) throw new Error("Es un archivo .xls antiguo. Ábrelo en Excel y usa Archivo → Guardar como → «Libro de Excel (.xlsx)»");
    if (esZip) return leerXlsx(buffer);
    if (/\.(xlsx|xlsm)$/.test(nombre)) throw new Error("El archivo no es un .xlsx válido o está dañado");
    if (/\.(csv|txt)$/.test(nombre)) return leerCsv(decodificarCsv(buffer));
    throw new Error("Formato no soportado. Usa .xlsx o .csv");
  }

  // ---------------- encabezados ----------------
  function mapearEncabezados(celdas) {
    var norm = celdas.map(normEncabezado), mapa = {}, usadas = {};
    Object.keys(SINONIMOS).forEach(function (campo) {
      for (var i = 0; i < norm.length; i++) {
        if (!norm[i] || usadas[i]) continue;
        if (SINONIMOS[campo].indexOf(norm[i]) !== -1) { mapa[campo] = i; usadas[i] = true; return; }
      }
    });
    Object.keys(SINONIMOS).forEach(function (campo) {
      if (mapa[campo] !== undefined) return;
      for (var i = 0; i < norm.length; i++) {
        var h = norm[i];
        if (!h || usadas[i]) continue;
        if (campo === "stock" && /min/.test(h)) continue;
        if (campo === "precio" && /(costo|compra)/.test(h)) continue;
        if (campo === "nombre" && /codigo/.test(h)) continue;
        var ok = SINONIMOS[campo].some(function (s) { return s.length >= 4 && (h.indexOf(s) === 0 || h.indexOf(" " + s) !== -1); });
        if (ok) { mapa[campo] = i; usadas[i] = true; return; }
      }
    });
    return mapa;
  }
  function buscarTabla(hojas) {
    var mejor = null;
    hojas.forEach(function (hoja, ih) {
      hoja.filas.slice(0, 25).forEach(function (fila, ifila) {
        var mapa = mapearEncabezados(fila.c);
        if (mapa.nombre === undefined || mapa.sku === undefined) return;
        var puntos = Object.keys(mapa).length * 10 + (sinAcentos(hoja.nombre) === "inventario" ? 5 : 0) - ih;
        if (!mejor || puntos > mejor.puntos) mejor = { hoja: hoja, indice: ifila, mapa: mapa, puntos: puntos };
      });
    });
    return mejor;
  }

  // ================================================================
  //  Análisis (qué se va a crear / actualizar)
  // ================================================================
  function distinto(campo, antes, despues) {
    if (campo === "stock" || campo === "stockMin" || campo === "precio" || campo === "costo") {
      var a = Number(antes);
      return !isFinite(a) || Math.abs(a - despues) > 0.004;
    }
    return String(antes == null ? "" : antes).trim() !== String(despues);
  }
  function formato(campo, v) {
    if (v === undefined || v === null || v === "") return "—";
    return campo === "precio" || campo === "costo" ? dinero(v) : String(v);
  }

  function analizar(hojas, productos, usuario) {
    var tabla = buscarTabla(hojas);
    if (!tabla) {
      var primera = (hojas[0] && hojas[0].filas[0]) ? hojas[0].filas[0].c.filter(Boolean).join(", ") : "(vacía)";
      throw new Error("No encontré las columnas CONCEPTO PRODUCTO y CODIGO. La primera fila del archivo tiene: " + primera +
        ". Usa la plantilla del sistema o pon esos títulos en la primera fila.");
    }
    var mapa = tabla.mapa;
    var plan = {
      hoja: tabla.hoja.nombre, filaEncabezado: tabla.hoja.filas[tabla.indice].n,
      columnas: COLUMNAS.map(function (c) { return { h: c.h, req: c.req, ok: mapa[c.campo] !== undefined }; }),
      nuevos: [], actualizar: [], sinCambios: 0, errores: [], advertencias: [], leidas: 0
    };
    function adv(n, sku, msg) { plan.advertencias.push({ n: n, sku: sku, msg: msg }); }
    function err(n, sku, msg) { plan.errores.push({ n: n, sku: sku, msg: msg }); }
    if (mapa.stock === undefined) adv(null, "", "No hay columna PIEZAS: se conservan las existencias actuales y los productos nuevos quedan en 0.");
    if (mapa.precio === undefined) adv(null, "", "No hay columna MONTO PUBLICO: se conservan los precios actuales y los productos nuevos quedan en $0.");
    if (mapa.ubicacion === undefined) adv(null, "", "No hay columna UBICACIÓN: se conservan las actuales y los productos nuevos quedan en «SIN-UBI».");

    var existentes = new Map(), repetidosSistema = new Set();
    (productos || []).forEach(function (p) {
      var k = String((p.value && p.value.sku) || "").trim().toLowerCase();
      if (!k) return;
      if (existentes.has(k)) repetidosSistema.add(k); else existentes.set(k, p);
    });

    var vistos = new Map();
    var filas = tabla.hoja.filas.slice(tabla.indice + 1);
    if (filas.length > MAX_FILAS) throw new Error("El archivo tiene " + filas.length + " filas; el máximo por carga es " + MAX_FILAS + ". Divídelo en varios archivos.");

    filas.forEach(function (fila) {
      function val(campo) {
        if (mapa[campo] === undefined) return null;
        var v = fila.c[mapa[campo]];
        return v == null ? "" : String(v).trim();
      }
      var todos = Object.keys(mapa).map(function (k) { return val(k); });
      if (todos.every(function (v) { return !v; })) return;
      plan.leidas++;
      var n = fila.n, sku = val("sku") || "", nombre = val("nombre") || "";
      if (!sku) { err(n, "", "falta el CODIGO" + (nombre ? " de «" + nombre + "»" : "")); return; }
      if (sku.length > 80) { err(n, sku.slice(0, 20) + "…", "el CODIGO es demasiado largo (máx. 80 caracteres)"); return; }
      var k = sku.toLowerCase();
      if (vistos.has(k)) { err(n, sku, "CODIGO repetido en el archivo (ya está en la fila " + vistos.get(k) + ")"); return; }
      vistos.set(k, n);
      var ex = existentes.get(k);
      if (!nombre && !ex) { err(n, sku, "falta CONCEPTO PRODUCTO"); return; }

      var cambios = {}, problemas = [];
      if (nombre) cambios.nombre = nombre;
      var st = val("stock");
      if (st) {
        var rs = leerEntero(st);
        if (rs.error) problemas.push("PIEZAS «" + st + "» " + rs.error);
        else { cambios.stock = rs.valor; if (rs.redondeado) adv(n, sku, "PIEZAS «" + st + "» se redondeó a " + rs.valor); }
      }
      var pr = val("precio");
      if (pr) {
        var rp = leerDinero(pr);
        if (rp.error) problemas.push("MONTO PUBLICO «" + pr + "» " + rp.error);
        else cambios.precio = rp.valor;
      }
      var ub = val("ubicacion");
      if (ub) cambios.ubicacion = ub;
      var cat = val("categoria");
      if (cat) {
        var c = normCategoria(cat);
        if (c) cambios.categoria = c;
        else adv(n, sku, "CATEGORÍA «" + cat + "» no existe; " + (ex ? "se conserva la actual" : "se usa refacciones"));
      }
      var co = val("costo");
      if (co) {
        var rc = leerDinero(co);
        if (rc.error) adv(n, sku, "COSTO «" + co + "» " + rc.error + "; no se cambia");
        else cambios.costo = rc.valor;
      }
      var sm = val("stockMin");
      if (sm) {
        var rm = leerEntero(sm);
        if (rm.error) adv(n, sku, "STOCK MÍNIMO «" + sm + "» " + rm.error + "; no se cambia");
        else cambios.stockMin = rm.valor;
      }
      var prov = val("proveedor");
      if (prov) cambios.proveedor = prov;
      if (problemas.length) { err(n, sku, problemas.join("; ")); return; }

      if (ex) {
        if (repetidosSistema.has(k)) adv(n, sku, "hay más de un producto con este CODIGO en el sistema; se actualiza solo uno (usa «Validar códigos»)");
        var base = ex.value || {};
        var dif = Object.keys(cambios).filter(function (campo) { return distinto(campo, base[campo], cambios[campo]); })
          .map(function (campo) { return { campo: campo, antes: base[campo], despues: cambios[campo] }; });
        if (!dif.length) { plan.sinCambios++; return; }
        if (cambios.precio === 0 && dif.some(function (d) { return d.campo === "precio"; })) adv(n, sku, "MONTO PUBLICO en $0");
        plan.actualizar.push({ n: n, sku: ex.value.sku || sku, id: ex.id, nombre: cambios.nombre || base.nombre, base: base, cambios: cambios, dif: dif });
      } else {
        var precio = cambios.precio || 0;
        var nuevo = {
          sku: sku, nombre: nombre,
          categoria: cambios.categoria || "refacciones",
          stock: cambios.stock !== undefined ? cambios.stock : 0,
          stockMin: cambios.stockMin !== undefined ? cambios.stockMin : 5,
          costo: cambios.costo !== undefined ? cambios.costo : Math.round(precio * 0.65 * 100) / 100,
          precio: precio,
          proveedor: cambios.proveedor || "Importado Excel",
          ubicacion: cambios.ubicacion || "SIN-UBI",
          creadoPor: (usuario && usuario.username) || ""
        };
        if (mapa.stock !== undefined && cambios.stock === undefined) adv(n, sku, "PIEZAS vacías: se crea con 0");
        if (mapa.precio !== undefined && !precio) adv(n, sku, "MONTO PUBLICO vacío o $0: se crea con $0");
        plan.nuevos.push({ n: n, sku: sku, nombre: nombre, valor: nuevo });
      }
    });
    return plan;
  }

  // ================================================================
  //  Importar (flujo: leer → revisar → confirmar → guardar)
  // ================================================================
  var sesion = { ctx: null, plan: null, archivo: "", guardando: false, lote: "" };

  async function importar(archivo, ctx) {
    sesion.ctx = ctx;
    if (!ctx.esAdmin) { avisar(ctx, "Solo el Administrador puede cargar Excel"); limpiarInput(ctx); return; }
    if (sesion.guardando) { avisar(ctx, "Espera a que termine la carga en curso"); limpiarInput(ctx); return; }
    ctx.setCargando(true);
    ctx.setResultado({ fase: "leyendo", archivo: archivo.name });
    try {
      var hojas = await leerArchivo(archivo);
      var plan = analizar(hojas, ctx.productos, ctx.usuario);
      sesion.plan = plan; sesion.archivo = archivo.name; sesion.lote = Date.now().toString(36);
      ctx.setResultado({ fase: "revision", archivo: archivo.name, plan: plan });
    } catch (e) {
      ctx.setResultado({ fase: "error", archivo: archivo.name, mensaje: e.message || String(e) });
    } finally {
      ctx.setCargando(false);
      limpiarInput(ctx);
    }
  }
  function limpiarInput(ctx) { try { if (ctx.input && ctx.input.current) ctx.input.current.value = ""; } catch (e) { /* */ } }

  async function confirmar() {
    var ctx = sesion.ctx, plan = sesion.plan;
    if (!ctx || !plan || sesion.guardando) return;
    sesion.guardando = true;
    ctx.setCargando(true);
    var tareas = plan.nuevos.map(function (x) { return { tipo: "nuevo", x: x }; })
      .concat(plan.actualizar.map(function (x) { return { tipo: "actualizar", x: x }; }));
    var total = tareas.length, hechos = 0, creados = 0, actualizados = 0, fallas = [], siguiente = 0;
    var usuario = (ctx.usuario && ctx.usuario.username) || "";
    var progreso = function () { ctx.setResultado({ fase: "guardando", archivo: sesion.archivo, plan: plan, hechos: hechos, total: total }); };
    progreso();

    async function trabajador() {
      while (siguiente < tareas.length) {
        var t = tareas[siguiente++];
        try {
          if (t.tipo === "nuevo") {
            await api("records.create", { collection: "productos", value: t.x.valor, idempotency_key: "excel-" + sesion.lote + "-" + t.x.sku });
            creados++;
          } else {
            var valor = Object.assign({}, t.x.base, t.x.cambios, { actualizadoPor: usuario, actualizadoEn: new Date().toISOString() });
            await api("records.replace", { collection: "productos", id: t.x.id, value: valor });
            actualizados++;
          }
        } catch (e) {
          fallas.push({ n: t.x.n, sku: t.x.sku, msg: "no se pudo guardar: " + (e.message || e) });
        }
        hechos++;
        if (hechos % 5 === 0 || hechos === total) progreso();
      }
    }
    try {
      await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
      auditar(ctx, "Importar Excel inventario",
        "@" + usuario + " cargó «" + sesion.archivo + "»: " + creados + " nuevos, " + actualizados + " actualizados, " +
        plan.sinCambios + " sin cambios, " + (plan.errores.length + fallas.length) + " con error (códigos preservados tal cual)");
      try { if (ctx.recargar) await ctx.recargar(); } catch (e) { /* */ }
      ctx.setResultado({
        fase: "listo", archivo: sesion.archivo, plan: plan,
        creados: creados, actualizados: actualizados, fallas: fallas
      });
      avisar(ctx, (fallas.length ? "⚠️ " : "✅ ") + sesion.archivo + ": " + creados + " nuevos, " + actualizados + " actualizados, " + plan.sinCambios + " sin cambios", 6000);
    } finally {
      sesion.guardando = false;
      sesion.plan = null;
      ctx.setCargando(false);
    }
  }
  function cancelar() {
    if (sesion.guardando) return;
    sesion.plan = null;
    if (sesion.ctx) sesion.ctx.setResultado(null);
  }

  // ================================================================
  //  Panel de resultado (React)
  // ================================================================
  var CSS = [
    ".tvx{padding:16px;border-radius:16px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-size:13px}",
    ".tvx *{box-sizing:border-box}",
    ".tvx-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}",
    ".tvx-tit{font-weight:700;font-size:14px;display:flex;align-items:center;gap:8px}",
    ".tvx-sub{font-size:12px;color:var(--text-dim);margin-top:4px}",
    ".tvx-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:14px}",
    "@media (min-width:900px){.tvx-stats{grid-template-columns:repeat(4,minmax(0,1fr))}}",
    ".tvx-stat{padding:10px 12px;border-radius:12px;background:var(--surface-2);border:1px solid var(--border)}",
    ".tvx-stat span{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim)}",
    ".tvx-stat b{font-size:22px;font-weight:700}",
    ".tvx-stat.v b{color:#34d399}.tvx-stat.a b{color:#60a5fa}.tvx-stat.e b{color:#f87171}",
    ".tvx-cols{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}",
    ".tvx-col{font-size:11px;padding:3px 8px;border-radius:999px;border:1px solid var(--border);color:var(--text-dim)}",
    ".tvx-col.ok{border-color:rgba(52,211,153,.4);color:#a7f3d0}.tvx-col.no{border-color:rgba(234,179,8,.45);color:#fde68a}",
    ".tvx-sec{margin-top:14px}",
    ".tvx-sec h5{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-dim);margin:0 0 6px;font-weight:600}",
    ".tvx-tabla{max-height:300px;overflow:auto;border:1px solid var(--border);border-radius:12px}",
    ".tvx-tabla table{width:100%;border-collapse:collapse;font-size:12px}",
    ".tvx-tabla th{position:sticky;top:0;background:var(--surface-2);text-align:left;font-weight:600;color:var(--text-dim);padding:7px 10px;border-bottom:1px solid var(--border)}",
    ".tvx-tabla td{padding:7px 10px;border-bottom:1px solid var(--border);vertical-align:top}",
    ".tvx-tabla tr:last-child td{border-bottom:0}",
    ".tvx-cod{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;color:var(--text)}",
    ".tvx-tag{font-size:10px;padding:1px 7px;border-radius:6px;white-space:nowrap}",
    ".tvx-tag.n{background:rgba(52,211,153,.15);color:#6ee7b7}.tvx-tag.u{background:rgba(96,165,250,.15);color:#93c5fd}",
    ".tvx-dif{color:var(--text-dim)}.tvx-dif b{color:var(--text);font-weight:600}",
    ".tvx-lista{max-height:180px;overflow:auto;border-radius:12px;padding:8px 12px;font-size:12px;line-height:1.55}",
    ".tvx-lista.e{background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.3);color:#fecaca}",
    ".tvx-lista.w{background:rgba(234,179,8,.08);border:1px solid rgba(234,179,8,.3);color:#fde68a}",
    ".tvx-acc{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}",
    ".tvx-btn{border-radius:12px;padding:10px 16px;font:inherit;font-weight:700;cursor:pointer;border:1px solid transparent}",
    ".tvx-btn:disabled{opacity:.45;cursor:not-allowed}",
    ".tvx-ok{background:#059669;color:#fff}.tvx-ok:hover:not(:disabled){background:#10b981}",
    ".tvx-sec2{background:var(--surface-2);border-color:var(--border);color:var(--text)}",
    ".tvx-barra{height:8px;border-radius:999px;background:var(--surface-3);overflow:hidden;margin-top:12px}",
    ".tvx-barra i{display:block;height:100%;background:#10b981;transition:width .2s}",
    ".tvx-msg{margin-top:10px;font-size:13px;line-height:1.5}"
  ].join("\n");
  function estilos() {
    if (document.getElementById("tvx-css")) return;
    var st = document.createElement("style"); st.id = "tvx-css"; st.textContent = CSS; document.head.appendChild(st);
  }

  function Panel(props) {
    var R = tvs().React, e = R.createElement, r = props.r;
    estilos();
    if (!r) return null;
    var cerrar = function () { if (r.fase === "revision") cancelar(); else props.setR(null); };
    function fila(n) { return n ? "Fila " + n : "Archivo"; }

    if (r.fase === "leyendo") {
      return e("div", { className: "tvx" }, e("div", { className: "tvx-tit" }, "Leyendo «" + r.archivo + "»…"),
        e("div", { className: "tvx-barra" }, e("i", { style: { width: "35%" } })));
    }
    if (r.fase === "error") {
      return e("div", { className: "tvx" },
        e("div", { className: "tvx-tit", style: { color: "#fca5a5" } }, "No se pudo leer «" + r.archivo + "»"),
        e("div", { className: "tvx-msg" }, r.mensaje),
        e("div", { className: "tvx-sub" }, "Consejo: descarga la «Plantilla .XLSX» o «Descargar inventario», llena la hoja «Inventario» sin cambiar los títulos y guárdala como .xlsx."),
        e("div", { className: "tvx-acc" }, e("button", { className: "tvx-btn tvx-sec2", onClick: cerrar }, "Cerrar")));
    }
    var p = r.plan;
    if (!p) return null;
    var cambios = p.nuevos.length + p.actualizar.length;

    var stats = e("div", { className: "tvx-stats" },
      e("div", { className: "tvx-stat v" }, e("span", null, r.fase === "listo" ? "Nuevos creados" : "Nuevos"), e("b", null, r.fase === "listo" ? r.creados : p.nuevos.length)),
      e("div", { className: "tvx-stat a" }, e("span", null, r.fase === "listo" ? "Actualizados" : "Se actualizan"), e("b", null, r.fase === "listo" ? r.actualizados : p.actualizar.length)),
      e("div", { className: "tvx-stat" }, e("span", null, "Sin cambios"), e("b", null, p.sinCambios)),
      e("div", { className: "tvx-stat e" }, e("span", null, "Con error (no se cargan)"), e("b", null, p.errores.length + ((r.fallas && r.fallas.length) || 0))));

    var columnas = e("div", { className: "tvx-cols" }, p.columnas.map(function (c) {
      return e("span", { key: c.h, className: "tvx-col " + (c.ok ? "ok" : c.req ? "no" : "") }, (c.ok ? "✓ " : c.req ? "✗ " : "– ") + c.h);
    }));

    var listaCambios = p.nuevos.map(function (x) { return { n: x.n, sku: x.sku, nombre: x.nombre, tipo: "n", texto: "PIEZAS " + x.valor.stock + " · MONTO " + dinero(x.valor.precio) + " · " + x.valor.ubicacion }; })
      .concat(p.actualizar.map(function (x) {
        return { n: x.n, sku: x.sku, nombre: x.nombre, tipo: "u", dif: x.dif };
      })).sort(function (a, b) { return a.n - b.n; });
    var LIM = 200;
    var tabla = cambios > 0 && e("div", { className: "tvx-sec" },
      e("h5", null, "Cambios" + (cambios > LIM ? " (primeros " + LIM + " de " + cambios + ")" : "")),
      e("div", { className: "tvx-tabla" }, e("table", null,
        e("thead", null, e("tr", null, e("th", null, "Fila"), e("th", null, "Código"), e("th", null, "Producto"), e("th", null, ""), e("th", null, "Detalle"))),
        e("tbody", null, listaCambios.slice(0, LIM).map(function (c) {
          return e("tr", { key: c.tipo + c.n },
            e("td", null, c.n), e("td", { className: "tvx-cod" }, c.sku), e("td", null, c.nombre),
            e("td", null, e("span", { className: "tvx-tag " + c.tipo }, c.tipo === "n" ? "Nuevo" : "Actualiza")),
            e("td", { className: "tvx-dif" }, c.tipo === "n" ? c.texto : c.dif.map(function (d, i) {
              return e("span", { key: d.campo }, (i ? " · " : "") + ETIQUETA[d.campo] + " " + formato(d.campo, d.antes) + " → ", e("b", null, formato(d.campo, d.despues)));
            })));
        })))));

    var errores = (p.errores || []).concat(r.fallas || []);
    var listaErr = errores.length > 0 && e("div", { className: "tvx-sec" }, e("h5", null, "Errores (" + errores.length + ") — estas filas no se cargan"),
      e("div", { className: "tvx-lista e" }, errores.slice(0, 300).map(function (x, i) {
        return e("div", { key: i }, fila(x.n) + (x.sku ? " · " + x.sku : "") + ": " + x.msg);
      })));
    var listaAdv = p.advertencias.length > 0 && e("div", { className: "tvx-sec" }, e("h5", null, "Avisos (" + p.advertencias.length + ") — se cargan igual"),
      e("div", { className: "tvx-lista w" }, p.advertencias.slice(0, 300).map(function (x, i) {
        return e("div", { key: i }, (x.n ? fila(x.n) + (x.sku ? " · " + x.sku : "") + ": " : "") + x.msg);
      })));

    var titulo, sub, acciones;
    if (r.fase === "revision") {
      titulo = "Revisa antes de guardar: «" + r.archivo + "»";
      sub = "Hoja «" + p.hoja + "» · encabezados en la fila " + p.filaEncabezado + " · " + p.leidas + " filas con datos. Aún no se ha guardado nada.";
      acciones = e("div", { className: "tvx-acc" },
        e("button", { className: "tvx-btn tvx-ok", disabled: cambios === 0, onClick: confirmar },
          cambios === 0 ? "No hay cambios que guardar" : "Confirmar y guardar " + cambios + (cambios === 1 ? " cambio" : " cambios")),
        e("button", { className: "tvx-btn tvx-sec2", onClick: cancelar }, "Cancelar"));
    } else if (r.fase === "guardando") {
      titulo = "Guardando «" + r.archivo + "»…";
      sub = r.hechos + " de " + r.total + " — no cierres esta página.";
      acciones = e("div", { className: "tvx-barra" }, e("i", { style: { width: (r.total ? Math.round(r.hechos * 100 / r.total) : 100) + "%" } }));
    } else {
      titulo = ((r.fallas && r.fallas.length) || p.errores.length ? "⚠️ " : "✅ ") + "Carga terminada: «" + r.archivo + "»";
      sub = "Códigos guardados tal cual. Puedes volver a cargar el mismo archivo: solo se aplican los cambios nuevos.";
      acciones = e("div", { className: "tvx-acc" }, e("button", { className: "tvx-btn tvx-sec2", onClick: cerrar }, "Cerrar"));
    }

    return e("div", { className: "tvx" },
      e("div", { className: "tvx-top" }, e("div", null, e("div", { className: "tvx-tit" }, titulo), e("div", { className: "tvx-sub" }, sub))),
      stats, r.fase === "revision" ? columnas : null,
      r.fase === "guardando" ? acciones : null,
      r.fase !== "guardando" ? tabla : null, listaErr, listaAdv,
      r.fase !== "guardando" ? acciones : null);
  }

  window.TVS_Excel = {
    descargarPlantilla: descargarPlantilla,
    descargarInventario: descargarInventario,
    importar: importar,
    confirmar: confirmar,
    cancelar: cancelar,
    Panel: Panel,
    // para pruebas
    _construirXlsx: construirXlsx,
    _leerArchivo: leerArchivo,
    _analizar: analizar,
    _aNumero: aNumero
  };
})();
