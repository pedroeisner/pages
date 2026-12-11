"use strict";

// Small, offline writers for the two report formats. Text and numbers are the only cell types.
const ReviewFormats = (() => {
  const utf8 = new TextEncoder();
  const accents = {
    "€":128,"…":133,"Š":138,"Œ":140,"Ž":142,"‘":145,"’":146,"“":147,"”":148,
    "•":149,"–":150,"—":151,"™":153,"š":154,"œ":156,"ž":158,"Ÿ":159
  };
  const printable = character => {
    const code = character.codePointAt(0);
    if (code>=32 && code<=126 || code>=160 && code<=255) return character;
    if (Object.hasOwn(accents,character)) return character;
    const simplified = character.normalize("NFKD").replace(/\p{M}/gu,"");
    return simplified!==character && /^[ -~]+$/.test(simplified) ? simplified : "?";
  };
  const pdfText = value => [...String(value).replace(/\s/g," ")].map(character=>{
    const safe = printable(character);
    const code = accents[character] ?? safe.codePointAt(0);
    if (code>=128) return "\\"+code.toString(8).padStart(3,"0");
    return safe.replace(/[()\\]/g,"\\$&");
  }).join("");
  const glyph = character => {
    if (/[ilI.,'|!]/.test(character)) return .26;
    if (/[mwMW@%&]/.test(character)) return .84;
    if (character===" ") return .28;
    if (/[A-ZÁÉÍÓÚÑ]/.test(character)) return .69;
    return .56;
  };
  const widthOf = (text,size,bold=false) => [...text].reduce((width,char)=>width+glyph(char),0)*size*(bold?1.05:1);
  function linesOf(text,maxWidth,size,bold,maxLines) {
    const lines = [];
    let line = "";
    function push(value) {
      if (lines.length===maxLines) {
        let last = lines.at(-1);
        while (widthOf(last+"…",size,bold)>maxWidth) last = last.slice(0,-1);
        lines[lines.length-1] = last+"…";
        return false;
      }
      lines.push(value);
      return true;
    }
    for (const word of String(text).trim().split(/\s+/)) {
      const combined = line ? line+" "+word : word;
      if (widthOf(combined,size,bold)<=maxWidth) {
        line = combined;
        continue;
      }
      if (line && !push(line)) return lines;
      line = "";
      for (const char of word) {
        if (line && widthOf(line+char,size,bold)>maxWidth) {
          if (!push(line)) return lines;
          line = "";
        }
        line += char;
      }
    }
    if (line) push(line);
    return lines;
  }

  function pdf() {
    const height = 842, width = 595;
    const pages = [];
    const ink = "0.13 0.14 0.15";
    const muted = "0.32 0.34 0.36";
    const accent = "0.63 0.18 0.09";

    function page() {
      const commands = [];
      const number = value=>Number(value.toFixed(2));
      function text(value,x,y,{size=10,bold=false,color=ink}={}) {
        commands.push(`BT /F${bold?2:1} ${size} Tf ${color} rg 1 0 0 1 ${number(x)} ${number(height-y)} Tm (${pdfText(value)}) Tj ET`);
      }
      function paragraph(value,x,y,w,{size=10,bold=false,color=ink,leading=size+4,maxLines=8}={}) {
        const lines = linesOf(value,w,size,bold,maxLines);
        lines.forEach((line,index)=>text(line,x,y+leading*index,{size,bold,color}));
        return y+lines.length*leading;
      }
      function rect(x,y,w,h,color) {
        commands.push(`${color} rg ${number(x)} ${number(height-y-h)} ${number(w)} ${number(h)} re f`);
      }
      function rule(x0,y,x1,color="0.84 0.86 0.87") {
        commands.push(`${color} RG 0.5 w ${x0} ${number(height-y)} m ${x1} ${number(height-y)} l S`);
      }
      const next = {text,paragraph,rect,rule,commands};
      pages.push(next);
      return next;
    }

    function bytes() {
      const pageRefs = pages.map((_,i)=>5+i*2);
      const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids ["+pageRefs.map(i=>i+" 0 R").join(" ")+"] /Count "+pages.length+" >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
      ];
      pages.forEach(({commands},index)=>{
        const stream = commands.join("\n")+"\n";
        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageRefs[index]+1} 0 R >>`,
          `<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
      });
      let output = "%PDF-1.4\n";
      const offsets = objects.map((object,index)=>{
        const offset = output.length;
        output += (index+1)+" 0 obj\n"+object+"\nendobj\n";
        return offset;
      });
      const xref = output.length;
      output += "xref\n0 "+(offsets.length+1)+"\n0000000000 65535 f \n"
        +offsets.map(offset=>String(offset).padStart(10,"0")+" 00000 n \n").join("")
        +"trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
      return utf8.encode(output);
    }
    return {page,bytes,ink,muted,accent};
  }

  const crcTable = Array.from({length:256},(_,index)=>{
    let crc = index;
    for (let bit=0;bit<8;bit++) crc = (crc>>>1)^((crc&1)?0xedb88320:0);
    return crc>>>0;
  });
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc>>>8)^crcTable[(crc^byte)&255];
    return (crc^0xffffffff)>>>0;
  }
  function zip(files) {
    const entries = [], directory = [];
    let offset = 0, directorySize = 0;
    for (const [path,text] of Object.entries(files)) {
      const name = utf8.encode(path), content = utf8.encode(text), crc = crc32(content);
      const local = new Uint8Array(30+name.length);
      const l = new DataView(local.buffer);
      l.setUint32(0,0x04034b50,true);
      l.setUint16(4,20,true);
      l.setUint16(12,33,true); // DOS date 1980-01-01.
      l.setUint32(14,crc,true);
      l.setUint32(18,content.length,true);
      l.setUint32(22,content.length,true);
      l.setUint16(26,name.length,true);
      local.set(name,30);
      entries.push(local,content);

      const central = new Uint8Array(46+name.length);
      const c = new DataView(central.buffer);
      c.setUint32(0,0x02014b50,true);
      c.setUint16(4,20,true);
      c.setUint16(6,20,true);
      c.setUint16(14,33,true);
      c.setUint32(16,crc,true);
      c.setUint32(20,content.length,true);
      c.setUint32(24,content.length,true);
      c.setUint16(28,name.length,true);
      c.setUint32(42,offset,true);
      central.set(name,46);
      directory.push(central);
      offset += local.length+content.length;
      directorySize += central.length;
    }
    const end = new Uint8Array(22);
    const e = new DataView(end.buffer);
    e.setUint32(0,0x06054b50,true);
    e.setUint16(8,directory.length,true);
    e.setUint16(10,directory.length,true);
    e.setUint32(12,directorySize,true);
    e.setUint32(16,offset,true);
    return [...entries,...directory,end];
  }

  function xml(value) {
    const text = String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu,"");
    // Excel limits text in an individual cell to 32,767 UTF-16 code units.
    const clipped = text.length>32767 ? text.slice(0,32764).replace(/[\ud800-\udbff]$/u,"")+"…" : text;
    return clipped.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
      .replace(/"/g,"&quot;").replace(/'/g,"&apos;");
  }
  const column = index => {
    let label = "";
    for (let n=index+1;n>0;n=Math.floor((n-1)/26)) label = String.fromCharCode(65+(n-1)%26)+label;
    return label;
  };
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRels = "http://schemas.openxmlformats.org/package/2006/relationships";
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  function worksheet({headers,rows,widths}) {
    const columns = widths.map((width,index)=>`<col min="${index+1}" max="${index+1}" width="${width}" customWidth="1"/>`).join("");
    const data = [headers,...rows].map((row,index)=>{
      const cells = row.map((value,j)=>{
        const ref = column(j)+(index+1);
        if (value===null || value===undefined || value==="") return "";
        if (typeof value==="number" && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
        return `<c r="${ref}" t="inlineStr" s="${index===0?1:2}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
      }).join("");
      return `<row r="${index+1}">${cells}</row>`;
    }).join("");
    const range = "A1:"+column(headers.length-1)+(rows.length+1);
    return `${declaration}<worksheet xmlns="${main}"><dimension ref="${range}"/>
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols>${columns}</cols><sheetData>${data}</sheetData><autoFilter ref="${range}"/></worksheet>`;
  }
  function workbook(sheets) {
    const workbookSheets = sheets.map(({name},i)=>`<sheet name="${xml(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("");
    const rels = sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${office}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("");
    const types = sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");
    const files = Object.fromEntries(sheets.map((sheet,i)=>["xl/worksheets/sheet"+(i+1)+".xml",worksheet(sheet)]));
    return zip({
      "[Content_Types].xml":`${declaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
        <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${types}</Types>`,
      "_rels/.rels":`${declaration}<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      "xl/workbook.xml":`${declaration}<workbook xmlns="${main}" xmlns:r="${office}"><bookViews><workbookView/></bookViews><sheets>${workbookSheets}</sheets></workbook>`,
      "xl/_rels/workbook.xml.rels":`${declaration}<Relationships xmlns="${packageRels}">${rels}<Relationship Id="rId${sheets.length+1}" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
      "xl/styles.xml":`${declaration}<styleSheet xmlns="${main}">
        <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
        <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF393D46"/><bgColor indexed="64"/></patternFill></fill></fills>
        <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
        <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
        <cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
        <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
      ...files
    });
  }
  return {pdf,workbook};
})();
