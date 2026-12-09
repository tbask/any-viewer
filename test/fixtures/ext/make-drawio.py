"""Builds test/fixtures/ext/flow.drawio: two pages in the two encodings draw.io writes.

Page 1 is plain XML, page 2 is the same kind of model deflated and base64-encoded
(the form draw.io used by default before version 14 and still reads).
"""
import base64
import urllib.parse
import zlib
from pathlib import Path

PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

PAGE1 = f"""<mxGraphModel dx="800" dy="600" grid="1" gridSize="10" pageWidth="827" pageHeight="1169" background="#ffffff">
  <root>
    <mxCell id="0"/>
    <mxCell id="1" parent="0"/>
    <mxCell id="start" value="Start" style="ellipse;whiteSpace=wrap;html=1;fillColor=#d5e8d4;strokeColor=#82b366;" vertex="1" parent="1">
      <mxGeometry x="160" y="40" width="120" height="60" as="geometry"/>
    </mxCell>
    <mxCell id="check" value="Is the &lt;b&gt;request&lt;/b&gt;&lt;br&gt;valid?" style="rhombus;whiteSpace=wrap;html=1;fillColor=#fff2cc;strokeColor=#d6b656;" vertex="1" parent="1">
      <mxGeometry x="150" y="160" width="140" height="100" as="geometry"/>
    </mxCell>
    <mxCell id="work" value="Process the request" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontSize=14;fontStyle=1" vertex="1" parent="1">
      <mxGeometry x="160" y="330" width="120" height="60" as="geometry"/>
    </mxCell>
    <mxCell id="reject" value="Reject" style="shape=process;whiteSpace=wrap;html=1;fontColor=#ff0000;" vertex="1" parent="1">
      <mxGeometry x="400" y="180" width="120" height="60" as="geometry"/>
    </mxCell>
    <mxCell id="db" value="Storage" style="shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;size=15;" vertex="1" parent="1">
      <mxGeometry x="420" y="320" width="80" height="80" as="geometry"/>
    </mxCell>
    <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;" edge="1" parent="1" source="start" target="check">
      <mxGeometry relative="1" as="geometry"/>
    </mxCell>
    <mxCell id="e2" value="yes" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;" edge="1" parent="1" source="check" target="work">
      <mxGeometry relative="1" as="geometry"/>
    </mxCell>
    <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;dashed=1;strokeColor=#b85450;" edge="1" parent="1" source="check" target="reject">
      <mxGeometry relative="1" as="geometry"/>
    </mxCell>
    <mxCell id="e3label" value="no" style="edgeLabel;html=1;align=center;verticalAlign=middle;resizable=0;points=[];" vertex="1" connectable="0" parent="e3">
      <mxGeometry x="-0.2" relative="1" as="geometry"><mxPoint as="offset"/></mxGeometry>
    </mxCell>
    <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;html=1;exitX=1;exitY=0.5;exitDx=0;exitDy=0;entryX=0;entryY=0.5;entryDx=0;entryDy=0;startArrow=classic;endArrow=none;" edge="1" parent="1" source="work" target="db">
      <mxGeometry relative="1" as="geometry"/>
    </mxCell>
    <mxCell id="e5" style="html=1;endArrow=block;" edge="1" parent="1" source="reject">
      <mxGeometry relative="1" as="geometry">
        <mxPoint x="620" y="210" as="targetPoint"/>
        <Array as="points"><mxPoint x="570" y="150"/></Array>
      </mxGeometry>
    </mxCell>
    <mxCell id="icon" value="Logo" style="shape=image;verticalLabelPosition=bottom;verticalAlign=top;imageAspect=0;image=data:image/png,{PIXEL};" vertex="1" parent="1">
      <mxGeometry x="40" y="40" width="48" height="48" as="geometry"/>
    </mxCell>
    <mxCell id="aws" value="Queue" style="shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.sqs;fillColor=#E7157B;strokeColor=#ffffff;fontColor=#232F3E;" vertex="1" parent="1">
      <mxGeometry x="40" y="340" width="60" height="60" as="geometry"/>
    </mxCell>
    <mxCell id="hidden" value="Hidden layer text" style="rounded=0;" vertex="1" parent="layer2">
      <mxGeometry x="600" y="600" width="120" height="40" as="geometry"/>
    </mxCell>
    <mxCell id="layer2" value="Off" parent="0" visible="0"/>
  </root>
</mxGraphModel>"""

PAGE2 = """<mxGraphModel>
  <root>
    <mxCell id="0"/>
    <mxCell id="1" parent="0"/>
    <mxCell id="pool" value="Team" style="swimlane;whiteSpace=wrap;html=1;startSize=30;fillColor=#f5f5f5;" vertex="1" parent="1">
      <mxGeometry x="40" y="40" width="360" height="200" as="geometry"/>
    </mxCell>
    <mxCell id="a" value="Plain&#10;two lines" style="rounded=0;whiteSpace=wrap;" vertex="1" parent="pool">
      <mxGeometry x="20" y="60" width="120" height="60" as="geometry"/>
    </mxCell>
    <UserObject label="Wrapped cell" link="https://example.com" id="b">
      <mxCell style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="pool">
        <mxGeometry x="220" y="60" width="120" height="60" as="geometry"/>
      </mxCell>
    </UserObject>
    <mxCell id="ab" value="" style="endArrow=classic;html=1;" edge="1" parent="pool" source="a" target="b">
      <mxGeometry relative="1" as="geometry"/>
    </mxCell>
  </root>
</mxGraphModel>"""


def compressed(xml: str) -> str:
    deflate = zlib.compressobj(9, zlib.DEFLATED, -15)
    data = deflate.compress(urllib.parse.quote(xml, safe="~()*!.'").encode("utf-8")) + deflate.flush()
    return base64.b64encode(data).decode("ascii")


out = f"""<mxfile host="app.diagrams.net" agent="test fixture" version="24.7.17">
  <diagram id="page-1" name="Flow">
    {PAGE1}
  </diagram>
  <diagram id="page-2" name="Team">{compressed(PAGE2)}</diagram>
</mxfile>
"""
Path(__file__).with_name("flow.drawio").write_text(out, encoding="utf-8")
