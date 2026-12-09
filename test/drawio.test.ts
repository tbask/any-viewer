import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { SlideShape } from '../src/core/slidemodel';
import { detectFormat, formatFromName, isImplemented, kindOf } from '../src/detect';
import { parseSlides } from '../src/formats/documents';
import { drawioColor, labelParas, parseDrawio, parseStyle, routeEdge, stencilLayers } from '../src/formats/drawio';

const bytes = readFileSync(new URL('./fixtures/ext/flow.drawio', import.meta.url));
const xml = bytes.toString('utf8');
const textOf = (shape: SlideShape) => (shape.paras ?? []).map((p) => p.runs.map((r) => (r.k === 'text' ? r.text : '')).join('')).join('\n');

describe('drawio: detection', () => {
  it('is recognised by extension and by content, also under .xml', async () => {
    expect(formatFromName('scheme.drawio')).toBe('drawio');
    expect(formatFromName('scheme.dio')).toBe('drawio');
    expect(kindOf('drawio')).toBe('diagram');
    expect(isImplemented('drawio')).toBe(true);
    expect(await detectFormat(new Blob([bytes]), { name: 'scheme.xml' })).toBe('drawio');
    expect(await detectFormat(new Blob([bytes]))).toBe('drawio');
    expect(await detectFormat(new Blob(['<?xml version="1.0"?><root/>']), { name: 'data.xml' })).toBe('xml');
  });
});

describe('drawio: pages', () => {
  const model = parseDrawio(xml);

  it('reads a page given as XML and a page given deflated', () => {
    expect(model.slides).toHaveLength(2);
    expect(model.slides.map((s) => s.title)).toEqual(['Flow', 'Team']);
    expect(model.slides[1].shapes.map(textOf).filter(Boolean)).toEqual(['Team', 'Plain\ntwo lines', 'Wrapped cell']);
  });

  it('a page is cut to its content and has a size of its own', () => {
    const [flow, team] = model.slides;
    expect(team.w).toBe(360 + 48);
    expect(team.h).toBe(200 + 48);
    expect(flow.w).toBeGreaterThan(team.w!);
    expect(model.width).toBe(Math.max(flow.w!, team.w!));
    for (const shape of flow.shapes) expect(shape.x).toBeGreaterThanOrEqual(0);
  });

  it('shapes get their outline, colours and text', () => {
    const shapes = model.slides[0].shapes;
    const find = (text: string) => shapes.find((s) => textOf(s) === text)!;
    expect(find('Start')).toMatchObject({ shape: 'ellipse', fill: '#d5e8d4', stroke: '#82b366', w: 120, h: 60 });
    expect(find('Is the request\nvalid?')).toMatchObject({ geom: 'diamond', fill: '#fff2cc' });
    const bold = find('Is the request\nvalid?').paras![0].runs.find((r) => r.k === 'text' && r.text === 'request');
    expect(bold).toMatchObject({ s: { b: 1 } });
    expect(find('Process the request')).toMatchObject({ shape: 'round' });
    expect(find('Process the request').paras![0].runs[0]).toMatchObject({ s: { b: 1, size: 10.5 } });
    expect(find('Reject').path).toBeDefined();
    expect(find('Reject').paras![0].runs[0]).toMatchObject({ s: { color: '#ff0000' } });
    expect(find('Storage')).toMatchObject({ geom: 'can' });
  });

  it('a hidden layer is not shown', () => {
    expect(model.slides[0].shapes.some((s) => textOf(s).includes('Hidden'))).toBe(false);
  });

  it('an embedded picture is taken, its label goes under it', () => {
    const shapes = model.slides[0].shapes;
    const picture = shapes.find((s) => s.img)!;
    expect(model.images[picture.img!].mime).toBe('image/png');
    expect(new Uint8Array(model.images[picture.img!].data).slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
    const label = shapes.find((s) => textOf(s) === 'Logo')!;
    expect(label.y).toBe(picture.y + picture.h);
  });

  it('a shape of a stencil library becomes a frame with its label, and the model says so', () => {
    const queue = model.slides[0].shapes.find((s) => textOf(s) === 'Queue')!;
    expect(queue).toMatchObject({ shape: 'rect', fill: '#e7157b', w: 60, h: 60 });
    expect(model.simplified).toBe(true);
    expect(parseDrawio('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="A" style="rounded=0;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>').simplified).toBeUndefined();
  });

  it('children of a container are placed relative to it', () => {
    const shapes = model.slides[1].shapes;
    const pool = shapes[0];
    const inner = shapes.find((s) => textOf(s) === 'Plain\ntwo lines')!;
    expect(inner.x - pool.x).toBe(20);
    expect(inner.y - pool.y).toBe(60);
  });

  it('connectors: straight between facing shapes, with arrows, dashes and labels', () => {
    const shapes = model.slides[0].shapes;
    const lines = shapes.filter((s) => s.shape === 'line');
    expect(lines).toHaveLength(5);
    const start = shapes.find((s) => textOf(s) === 'Start')!;
    const down = lines[0];
    // Start → decision: one vertical segment from the bottom of the ellipse.
    expect(down.points).toEqual([0, 0, 0, 60]);
    expect(down.x).toBe(start.x + 60);
    expect(down.y).toBe(start.y + 60);
    expect(down.arrowEnd).toBe(true);
    expect(lines[2]).toMatchObject({ dash: true, stroke: '#b85450' });
    expect(lines[3]).toMatchObject({ arrowStart: true });
    expect(lines[3].arrowEnd).toBeUndefined();
    // A loose end and a waypoint.
    expect(lines[4].points).toHaveLength(6);
    expect(shapes.filter((s) => s.nowrap && s.w === 2).map(textOf).sort()).toEqual(['no', 'yes']);
  });

  it('goes through the common entry point of presentations', async () => {
    const viaBlob = await parseSlides('drawio', new Blob([bytes]));
    expect(viaBlob.slides).toHaveLength(2);
  });

  it('a file that is not a diagram is an error', () => {
    expect(() => parseDrawio('<svg xmlns="http://www.w3.org/2000/svg"/>')).toThrow();
    expect(() => parseDrawio('<mxfile></mxfile>')).toThrow();
  });
});

describe('drawio: styles, labels and routing', () => {
  it('style strings', () => {
    expect(parseStyle('ellipse;whiteSpace=wrap;html=1;image=data:image/png,AAA=;')).toEqual({ names: ['ellipse'], style: { whiteSpace: 'wrap', html: '1', image: 'data:image/png,AAA=' } });
  });

  it('colours', () => {
    expect(drawioColor('#FF0000')).toBe('#ff0000');
    expect(drawioColor('none', '#000000')).toBeUndefined();
    expect(drawioColor('default', '#000000')).toBe('#000000');
    expect(drawioColor(undefined, '#ffffff')).toBe('#ffffff');
    expect(drawioColor('light-dark(#1A2B3C, #ffffff)')).toBe('#1a2b3c');
    expect(drawioColor('rgb(255, 0, 16)')).toBe('#ff0010');
    expect(drawioColor('#abc')).toBe('#aabbcc');
    expect(drawioColor('red')).toBe('#ff0000');
  });

  it('an HTML label keeps text and simple formatting; scripts and markup do not get through', () => {
    const paras = labelParas('<div style="text-align:left">One <font color="#0000FF">blue</font></div><script>alert(1)</script><p><i>Two</i></p><img src="http://x/y.png" onerror="x()">', true, { size: 9 }, 'center');
    expect(paras.map((p) => p.runs.map((r) => (r.k === 'text' ? r.text : '')).join(''))).toEqual(['One blue', 'Two']);
    expect(paras[0].align).toBe('left');
    expect(paras[0].runs[1]).toMatchObject({ s: { color: '#0000ff' } });
    expect(paras[1].runs[0]).toMatchObject({ s: { i: 1 } });
    expect(JSON.stringify(paras)).not.toContain('alert');
  });

  it('text the author made invisible is not shown', () => {
    const paras = labelParas('<span style="color: rgba(0 , 0 , 0 , 0) ; font-size: 0px">%3CmxGraphModel%3E</span>443', true, { size: 9 }, 'center');
    expect(paras.map((p) => p.runs.map((r) => (r.k === 'text' ? r.text : '')).join(''))).toEqual(['443']);
    expect(labelParas('<span style="font-size: 0px">junk</span>', true, { size: 9 }, 'center')).toEqual([]);
  });

  it('the label of a connector is placed along the line and at its distance from it', () => {
    const edge = (geometry: string) => parseDrawio(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="e" edge="1" parent="1" style="endArrow=none;"><mxGeometry relative="1" as="geometry"><mxPoint x="0" y="100" as="sourcePoint"/><mxPoint x="200" y="100" as="targetPoint"/></mxGeometry></mxCell><mxCell id="l" value="443" style="edgeLabel;" vertex="1" connectable="0" parent="e">${geometry}</mxCell></root></mxGraphModel>`).slides[0].shapes;
    const middle = edge('<mxGeometry relative="1" as="geometry"/>');
    const moved = edge('<mxGeometry x="0.5" y="-15" relative="1" as="geometry"><mxPoint x="4" as="offset"/></mxGeometry>');
    const label = (shapes: SlideShape[]) => shapes.find((s) => s.nowrap)!;
    const line = (shapes: SlideShape[]) => shapes.find((s) => s.shape === 'line')!;
    expect(label(middle).x + 1 - line(middle).x).toBe(100);
    expect(label(middle).y + 1).toBe(line(middle).y);
    // Three quarters of the way, 15 px to the side of the line, 4 px to the right.
    expect(label(moved).x + 1 - line(moved).x).toBe(154);
    expect(label(moved).y + 1 - line(moved).y).toBe(15);
  });

  it('a plain label is not read as HTML', () => {
    const paras = labelParas('a <b>\nc', false, { size: 9 }, 'center');
    expect(paras.map((p) => (p.runs[0] as { text: string }).text)).toEqual(['a <b>', 'c']);
  });

  it('an outline stored in the file is read: paths, arcs and how each is painted', () => {
    const stencil = (xml: string) => `stencil(${deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString('base64')})`;
    const layers = stencilLayers(stencil('<shape strokewidth="inherit"><foreground><path><move x="0" y="0"/><line x="100" y="0"/><line x="100" y="50"/><close/></path><fillstroke/><path><move x="0" y="100"/><arc rx="50" ry="50" x-axis-rotation="0" large-arc-flag="0" sweep-flag="1" x="100" y="100"/></path><stroke/><ellipse x="25" y="25" w="50" h="50"/><fill/></foreground></shape>'))!;
    expect(layers).toHaveLength(3);
    expect(layers[0]).toEqual({ path: ['M', 0, 0, 'L', 1, 0, 'L', 1, 0.5, 'Z'], fill: true, stroke: true });
    expect(layers[1]).toMatchObject({ fill: false, stroke: true });
    // A half circle becomes two curves that end where the arc ends.
    expect(layers[1].path.filter((item) => item === 'C')).toHaveLength(2);
    expect(layers[1].path.slice(-2).map((n) => Math.round((n as number) * 1000) / 1000)).toEqual([1, 1]);
    expect(layers[2]).toMatchObject({ fill: true, stroke: false });
    expect(stencilLayers('stencil(not base64!)')).toBeUndefined();
    const cell = (shape: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Server" style="shape=${shape};fillColor=#10739e;strokeColor=#ffffff;" vertex="1" parent="1"><mxGeometry width="50" height="90" as="geometry"/></mxCell></root></mxGraphModel>`;
    const model = parseDrawio(cell(stencil('<shape><foreground><path><move x="0" y="0"/><line x="100" y="100"/></path><stroke/></foreground></shape>')));
    expect(model.slides[0].shapes[0].layers).toHaveLength(1);
    expect(model.simplified).toBeUndefined();
  });

  it('a label keeps its empty lines, and spacing around it may be negative', () => {
    const paras = labelParas('<p><br></p><p>below</p>', true, { size: 9 }, 'center');
    expect(paras).toHaveLength(2);
    const model = parseDrawio('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="A" style="whiteSpace=wrap;spacingBottom=-90;spacingTop=-3;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>');
    expect(model.slides[0].shapes[0].pad).toEqual([1, 4, -86, 4]);
  });

  it('paragraphs of a label keep the margins a browser gives them, unless the style removes them', () => {
    const loose = labelParas('<p>one</p><p>two</p>', true, { size: 9 }, 'center');
    expect(loose.map((p) => [p.mt, p.mb])).toEqual([[9, undefined], [9, 9]]);
    const tight = labelParas('<p style="margin: 0px">one</p><p style="margin-top: 0; margin-bottom: 0px">two</p>', true, { size: 9 }, 'center');
    expect(tight.map((p) => [p.mt, p.mb])).toEqual([[undefined, undefined], [undefined, undefined]]);
  });

  it('an icon of a stencil library becomes a generic picture of the same kind of thing', () => {
    const one = (style: string) => parseDrawio(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" style="${style}" vertex="1" parent="1"><mxGeometry width="60" height="60" as="geometry"/></mxCell></root></mxGraphModel>`);
    expect(one('shape=mxgraph.aws3.postgre_sql_instance;fillColor=#2E73B8;').slides[0].shapes[0]).toMatchObject({ geom: 'can', fill: '#2e73b8' });
    expect(one('shape=mxgraph.citrix.cloud;strokeColor=none;').slides[0].shapes[0]).toMatchObject({ geom: 'cloud', fill: '#e8ecf1', stroke: '#5f6b7a' });
    expect(one('shape=mxgraph.cisco19.rect;prIcon=firewall;').slides[0].shapes[0].path).toBeDefined();
    const unknown = one('shape=mxgraph.something.odd;strokeColor=none;');
    expect(unknown.slides[0].shapes[0]).toMatchObject({ shape: 'rect', dash: true });
    expect(unknown.simplified).toBe(true);
  });

  it('a connector with right angles between shapes that do not face each other', () => {
    const a = { rect: { x: 0, y: 0, w: 100, h: 40 }, perimeter: 'rect' as const };
    const b = { rect: { x: 300, y: 200, w: 100, h: 40 }, perimeter: 'rect' as const };
    // One elbow: out of the side along the longer way, into the top of the other shape.
    expect(routeEdge(a, b, [], 'orthogonalEdgeStyle', false)).toEqual([{ x: 100, y: 20 }, { x: 350, y: 20 }, { x: 350, y: 200 }]);
    expect(routeEdge(a, b, [], 'entityRelationEdgeStyle', false)).toEqual([{ x: 100, y: 20 }, { x: 200, y: 20 }, { x: 200, y: 220 }, { x: 300, y: 220 }]);
    // Without a routing style the line is straight, from border to border.
    const straight = routeEdge(a, b, [], undefined, false)!;
    expect(straight).toHaveLength(2);
    expect(straight[0].x).toBeGreaterThan(50);
    expect(straight[1].y).toBeLessThanOrEqual(220);
  });
});
