"""Conservative .docx table filler. Trusted mappings and verified answers only."""
import io
import re
import zipfile
from docx import Document
from docx.oxml.ns import qn

PROTECTED = re.compile(
    r"\b(pric(?:e|es|ing|ed)|rates?|tariff|costs?|fees?|charges?|discount|commercial|"
    r"financial offer|form of tender|declaration|certif(?:y|ication)|attest|signature|"
    r"signatory|legally binding|accept(?:ance)?|terms and conditions|submit|submission confirmation|"
    r"exclusion grounds|conflict of interest|confirmations?|signed|artificial intelligence|ai[- ]assisted|"
    r"machine learning|debarment|exclusions?|legal capacity|self[- ]?certif\w*|commit to|undertaking|"
    r"financial submission|payment terms|non[- ]collusion|non[- ]canvassing)\b", re.I
)
MAX_BYTES = 20 * 1024 * 1024

def _check_package(data):
    if not isinstance(data, bytes) or len(data) > MAX_BYTES:
        raise ValueError("Invalid or oversized Word file")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 2000 or sum(x.file_size for x in entries) > 80 * 1024 * 1024:
            raise ValueError("Oversized Word package")
        if len({x.filename for x in entries}) != len(entries):
            raise ValueError("Duplicate Word package entries")
        for entry in entries:
            name = entry.filename.lower()
            if entry.flag_bits & 1 or "vbaproject" in name or "/embeddings/" in name:
                raise ValueError("Unsupported Word package")

def fill_word(data, *, kind, filename, org_id, tender_id, mappings):
    """Return filled bytes, filled IDs and manual IDs. Never overwrite answers.
    Mappings are supplied by a trusted adapter, not inferred from document text.
    Only exact, unique two-cell question/empty answer rows are supported.
    """
    _check_package(data)
    if kind not in ("psq", "quality") or PROTECTED.search(filename):
        raise ValueError("Document outside automation scope")
    doc = Document(io.BytesIO(data))
    # Refuse protected document titles, including mixed or mislabelled forms of tender.
    title = " ".join([doc.core_properties.title or ""] +
                     [p.text for p in doc.paragraphs if p.style and p.style.name in ("Title", "Heading 1")])
    if re.search(r"\b(form of tender|pricing schedule|declaration form|contract agreement)\b", title, re.I):
        raise ValueError("Protected document")
    prompts = {}
    for table in doc.tables:
        for row in table.rows:
            # Merged, nested or irregular rows are not safe targets.
            if len(row.cells) != 2 or len(row._tr.tc_lst) != 2:
                continue
            a, b = row.cells
            if a._tc is b._tc or any(c._tc.xpath("./w:tcPr/w:gridSpan | ./w:tcPr/w:vMerge") for c in (a,b)):
                continue
            if a.tables or b.tables:
                continue
            prompts.setdefault(a.text.strip(), []).append(b)
    filled, manual = [], []
    seen = set()
    if len({m.get("prompt") for m in mappings}) != len(mappings):
        raise ValueError("Duplicate field mappings")
    for m in mappings:
        ident, prompt, value = m.get("id"), m.get("prompt"), m.get("value")
        if not isinstance(ident, str) or ident in seen:
            raise ValueError("Invalid mapping ID")
        seen.add(ident)
        if (not isinstance(prompt, str) or not prompt.strip() or PROTECTED.search(prompt+" "+str(m.get("section","")))
                or m.get("kind") != kind or m.get("org_id") != org_id or m.get("tender_id") != tender_id
                or m.get("verified") is not True or m.get("legal") or m.get("pricing")
                or not m.get("evidence_refs") or not all(isinstance(x,str) and x.strip() for x in m["evidence_refs"])
                or not isinstance(value,str) or not value.strip() or len(value)>100000):
            manual.append(ident)
            continue
        cells = prompts.get(prompt, [])
        if len(cells) != 1:
            manual.append(ident)
            continue
        cell = cells[0]
        # Only a simple blank paragraph. Preserve styles, never remove controls or other content.
        if cell.text.strip() or len(cell.paragraphs) != 1:
            manual.append(ident)
            continue
        p = cell.paragraphs[0]
        if any(child.tag not in {qn("w:pPr"),qn("w:r")} for child in p._p):
            manual.append(ident)
            continue
        if any(child.tag not in {qn("w:rPr"),qn("w:t")} for run in p.runs for child in run._r):
            manual.append(ident)
            continue
        if any(child.tag not in {qn("w:tcPr"),qn("w:p")} for child in cell._tc):
            manual.append(ident)
            continue
        if p.runs:
            p.runs[0].text = value
        else:
            p.add_run(value)
        filled.append(ident)
    out = io.BytesIO()
    doc.save(out)
    # Preserve every original package part apart from the changed main document XML.
    # python-docx reserialises the main document, never use its rewritten unrelated parts.
    with zipfile.ZipFile(io.BytesIO(data)) as original, zipfile.ZipFile(io.BytesIO(out.getvalue())) as generated:
        result = io.BytesIO()
        with zipfile.ZipFile(result,"w") as output:
            for entry in original.infolist():
                output.writestr(entry, generated.read(entry.filename) if entry.filename=="word/document.xml" else original.read(entry.filename))
    return {"bytes": result.getvalue(), "filled": filled, "manual": manual}
