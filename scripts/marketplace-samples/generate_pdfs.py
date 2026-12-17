"""Create compact original study guides for the local Marketplace sample batch."""
import json
from pathlib import Path
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, ListFlowable, ListItem

root = Path(__file__).resolve().parents[2]
output = root / '.runtime' / 'qf-marketplace-samples-v1'
plan = json.loads((output / 'plan.json').read_text(encoding='utf-8'))
styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name='GuideTitle', fontName='Helvetica-Bold', fontSize=24, leading=29, spaceAfter=14, textColor=colors.HexColor('#151515')))
styles.add(ParagraphStyle(name='GuideBody', fontName='Helvetica', fontSize=11, leading=16, spaceAfter=10))
styles.add(ParagraphStyle(name='GuideHeading', fontName='Helvetica-Bold', fontSize=14, leading=19, spaceBefore=14, spaceAfter=9))

def footer(canvas, doc):
    canvas.setFont('Helvetica', 8)
    canvas.setFillColor(colors.HexColor('#666666'))
    canvas.drawString(46, 29, 'QuizFocus original sample resource for local functional testing')
    canvas.drawRightString(A4[0] - 46, 29, str(doc.page))

count = 0
for sample in plan['samples']:
    for file in sample['files']:
        if file['type'] != 'pdf':
            continue
        lesson = sample['topic']
        flow = [Paragraph(f"SAMPLE {sample['number']} | {escape(lesson['category'])}", styles['GuideBody']),
                Paragraph(escape(lesson['title']) + ' Study Guide', styles['GuideTitle']),
                Paragraph('Use these notes to review the topic, then answer the practice prompts in your own words. This original document is sample content for trying previews, downloads and listing workflows.', styles['GuideBody']),
                Paragraph('Key ideas', styles['GuideHeading'])]
        for note in lesson['notes']:
            flow.append(Paragraph(escape(note), styles['GuideBody']))
        flow.append(Paragraph('Practice prompts', styles['GuideHeading']))
        for index, question in enumerate(lesson['questions'], 1):
            flow.append(Paragraph(f"{index}. {escape(question['prompt'])}", styles['GuideBody']))
        flow.extend([Spacer(1, 13), Paragraph('Reflection', styles['GuideHeading']),
                     Paragraph('Explain one idea to another learner. Record what you found easy and what you would practise next.', styles['GuideBody'])])
        document = SimpleDocTemplate(str(output / file['name']), pagesize=A4, rightMargin=46, leftMargin=46, topMargin=42, bottomMargin=48,
                                     title=lesson['title'] + ' Study Guide', author='QuizFocus Sample Library')
        document.build(flow, onFirstPage=footer, onLaterPages=footer)
        count += 1
print(f'Generated {count} original PDF study guides.')
