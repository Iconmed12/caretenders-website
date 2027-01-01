import io
import unittest
import zipfile
from docx import Document
from word_fill import fill_word

class WordTest(unittest.TestCase):
    def fixture(self):
        d=Document()
        d.add_heading("Supplier questionnaire",1)
        t=d.add_table(rows=5,cols=2)
        for i,p in enumerate(["Describe your experience","Pricing schedule","Declaration","Existing answer","Describe your staffing"]):
            t.rows[i].cells[0].text=p
        t.rows[0].cells[1].paragraphs[0].add_run().bold=True
        t.rows[3].cells[1].text="Do not overwrite"
        d.sections[0].header.paragraphs[0].text="Original header"
        s=io.BytesIO(); d.save(s)
        return s.getvalue()
    def mapping(self,ident,prompt):
        return dict(id=ident,prompt=prompt,value="Verified example answer",kind="psq",org_id="org",tender_id="tender",verified=True,evidence_refs=["ref1"])
    def test_fill_real_docx(self):
        source=self.fixture()
        mappings=[self.mapping(str(i),p) for i,p in enumerate(["Describe your experience","Pricing schedule","Declaration","Existing answer","Describe your staffing"])]
        mappings[4]["evidence_refs"]=[]
        result=fill_word(source,kind="psq",filename="PSQ.docx",org_id="org",tender_id="tender",mappings=mappings)
        self.assertEqual(result["filled"],["0"])
        self.assertEqual(result["manual"],["1","2","3","4"])
        d=Document(io.BytesIO(result["bytes"]))
        self.assertEqual(d.tables[0].rows[0].cells[1].text,"Verified example answer")
        self.assertTrue(d.tables[0].rows[0].cells[1].paragraphs[0].runs[0].bold)
        self.assertEqual(d.tables[0].rows[1].cells[1].text,"")
        self.assertEqual(d.tables[0].rows[2].cells[1].text,"")
        self.assertEqual(d.tables[0].rows[3].cells[1].text,"Do not overwrite")
        with zipfile.ZipFile(io.BytesIO(source)) as a,zipfile.ZipFile(io.BytesIO(result["bytes"])) as b:
            for name in a.namelist():
                if name!="word/document.xml": self.assertEqual(a.read(name),b.read(name))
    def test_protected_document(self):
        with self.assertRaises(ValueError):
            fill_word(self.fixture(),kind="psq",filename="Form of Tender.docx",org_id="org",tender_id="tender",mappings=[])
    def test_wrong_tenant(self):
        result=fill_word(self.fixture(),kind="psq",filename="PSQ.docx",org_id="other",tender_id="tender",mappings=[self.mapping("x","Describe your experience")])
        self.assertEqual(result["filled"],[])
if __name__=="__main__": unittest.main()
