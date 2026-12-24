import { describe, expect, it } from 'vitest'
import AdmZip from 'adm-zip'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { chapterBody, convertDoc, docKind, odfToHtml, opfPath, rtfToHtml, slideOrder, slideToHtml, spineFiles } from './docConvert'
import { sanitizeDoc } from './docSanitize'

describe('which files are documents', () => {
  it('claims the office and ebook formats', () => {
    for (const e of ['.docx', '.odt', '.rtf', '.xlsx', '.ods', '.pptx', '.odp', '.epub']) {
      expect(docKind(e), e).not.toBeNull()
    }
  })

  it('leaves everything else alone', () => {
    // .pdf has its own viewer; .md and .txt are the text viewer's.
    for (const e of ['.pdf', '.md', '.txt', '.zip', '.png']) expect(docKind(e), e).toBeNull()
  })

  it('is case-insensitive, as Windows is', () => {
    expect(docKind('.DOCX')).toBe('word')
  })
})

describe('RTF', () => {
  it('keeps the words and the paragraph breaks', () => {
    const rtf = '{\\rtf1\\ansi\\deff0 Hello there\\par Second line\\par}'
    const html = rtfToHtml(rtf)
    expect(html).toContain('<p>Hello there</p>')
    expect(html).toContain('<p>Second line</p>')
  })

  it('drops the tables that carry no readable text', () => {
    const rtf = '{\\rtf1{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red0\\green0\\blue0;}Body text\\par}'
    expect(rtfToHtml(rtf)).toBe('<p>Body text</p>')
  })

  it('brings back accented and unicode characters', () => {
    expect(rtfToHtml("{\\rtf1 caf\\'e9\\par}")).toContain('café')
    expect(rtfToHtml('{\\rtf1 \\u8212? dash\\par}')).toContain('—')
  })

  it('escapes what it finds rather than trusting it', () => {
    expect(rtfToHtml('{\\rtf1 <script>alert(1)</script>\\par}')).not.toContain('<script>')
  })
})

// What WordPad and Word really write. `r` holds the body of one RTF.
describe('RTF as Word writes it', () => {
  const r = (body: string): string => rtfToHtml(`{\\rtf1\\ansi ${body}\\par}`)

  it('prints the characters that are written as words', () => {
    expect(r('It\\rquote s')).toBe('<p>It\u2019s</p>')
    expect(r('\\ldblquote Hi\\rdblquote  a\\endash b\\emdash c \\lquote d')).toBe(
      '<p>\u201cHi\u201d a\u2013b\u2014c \u2018d</p>'
    )
    expect(r('\\bullet  one')).toBe('<p>\u2022 one</p>')
  })

  it('reads a byte as Windows-1252, not as latin1', () => {
    expect(r("It\\'92s 5 \\'80")).toBe('<p>It\u2019s 5 \u20ac</p>')
  })

  it('reads a raw byte in the file the same way', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'prism-rtf-')), 'a.rtf')
    writeFileSync(file, Buffer.from('{\\rtf1 It\x92s\\par}', 'latin1'))
    expect(await convertDoc(file)).toBe('<p>It\u2019s</p>')
  })

  it('leaves out the stand-in after a unicode character, in every form', () => {
    expect(r("caf\\u233\\'e9 au")).toBe('<p>caf\u00e9 au</p>')
    expect(r('caf\\u233 e au')).toBe('<p>caf\u00e9 au</p>')
    expect(r('a\\u8212\\emdash b')).toBe('<p>a\u2014b</p>')
    expect(r("\\uc2\\u12354\\'82\\'a0x")).toBe('<p>\u3042x</p>')
    expect(r('\\uc0\\u233 tait')).toBe('<p>\u00e9tait</p>')
  })

  it('keeps the count of stand-ins to its own group', () => {
    expect(r('{\\uc0\\u233 a}\\u233 ?b')).toBe('<p>\u00e9a\u00e9b</p>')
    // A group that ends first: nothing outside it is a stand-in.
    expect(r('{\\u233}tait')).toBe('<p>\u00e9tait</p>')
    expect(r('\\u233\\par next')).toBe('<p>\u00e9</p>\n<p>next</p>')
  })

  it('reads the escaped spaces and hyphens', () => {
    expect(r('10\\~kr e\\_mail co\\-op \\{x\\}')).toBe('<p>10\u00a0kr e\u2011mail coop {x}</p>')
    expect(r('one\\\ntwo')).toBe('<p>one</p>\n<p>two</p>')
  })

  it('keeps the cells of a table row apart, and the row on one line', () => {
    const row = '\\trowd\\pard\\intbl A\\cell\\pard\\intbl B\\cell\\pard\\intbl C\\cell\\row'
    expect(r(row + ' \\trowd D\\cell E\\cell\\row')).toBe('<p>A\tB\tC</p>\n<p>D\tE</p>')
  })

  it('leaves out bookmark names and field codes, and keeps what a field shows', () => {
    expect(r('{\\*\\bkmkstart _Toc1}Intro{\\*\\bkmkend _Toc1}')).toBe('<p>Intro</p>')
    expect(r('See {\\field{\\*\\fldinst{HYPERLINK "http://a.example/"}}{\\fldrslt the site}}.')).toBe(
      '<p>See the site.</p>'
    )
    expect(r('{\\field{\\fldinst PAGE}{\\fldrslt 3}}')).toBe('<p>3</p>')
    expect(r('a{\\*\n\\unknowndest secret {\\b nested}}b')).toBe('<p>ab</p>')
  })

  it('keeps the words in a text box', () => {
    const box =
      '{\\shp{\\*\\shpinst\\shpleft0{\\sp{\\sn shapeType}{\\sv 202}}{\\shptxt Boxed\\par}}{\\shprslt{\\*\\do Boxed}}}'
    expect(r(box + 'After')).toBe('<p>Boxed</p>\n<p>After</p>')
  })

  it('keeps a footnote, in either form', () => {
    expect(r('Word{\\*\\footnote  A note.} on')).toBe('<p>Word A note. on</p>')
    expect(r('Word{\\footnote  A note.} on')).toBe('<p>Word A note. on</p>')
  })

  it('steps over binary data, whatever its bytes are', () => {
    expect(r('a{\\pict\\bin4 }}{{}b')).toBe('<p>ab</p>')
  })
})

describe('OpenDocument', () => {
  const odt = `<?xml version="1.0"?><office:document-content><office:body><office:text>
    <text:h text:outline-level="1">The Title</text:h>
    <text:p>First paragraph with <text:span>a span</text:span> inside.</text:p>
    <text:p/>
    <text:p>Caf&#233; &amp; cream</text:p>
  </office:text></office:body></office:document-content>`

  it('turns headings into headings and paragraphs into paragraphs', () => {
    const html = odfToHtml(odt)
    expect(html).toContain('<h2>The Title</h2>')
    expect(html).toContain('<p>First paragraph with a span inside.</p>')
  })

  it('skips empty paragraphs rather than filling the page with blanks', () => {
    expect(odfToHtml(odt).match(/<p>/g)?.length).toBe(2)
  })

  it('keeps a heading that follows an empty paragraph', () => {
    const xml = '<office:body><text:p text:style-name="P1"/><text:h>Title</text:h><text:h/><text:p>Body text</text:p></office:body>'
    expect(odfToHtml(xml)).toBe('<h2>Title</h2>\n<p>Body text</p>')
  })

  it('decodes entities', () => {
    expect(odfToHtml(odt)).toContain('Café &amp; cream')
  })
})

describe('PowerPoint', () => {
  it('reads slides in the order PowerPoint numbers them', () => {
    // Zip order is arbitrary, and slide10 sorts before slide2 as text.
    const names = ['ppt/slides/slide10.xml', 'ppt/slides/slide2.xml', 'ppt/slides/slide1.xml', 'ppt/theme/theme1.xml']
    expect(slideOrder(names)).toEqual([
      'ppt/slides/slide1.xml',
      'ppt/slides/slide2.xml',
      'ppt/slides/slide10.xml'
    ])
  })

  it('takes the first line as the slide title', () => {
    const xml = '<p:sld><a:p><a:r><a:t>Quarterly results</a:t></a:r></a:p><a:p><a:r><a:t>Revenue up</a:t></a:r></a:p></p:sld>'
    const html = slideToHtml(xml)
    expect(html).toContain('<h2>Quarterly results</h2>')
    expect(html).toContain('<p>Revenue up</p>')
  })

  it('joins the runs a single line is split across', () => {
    // PowerPoint splits a line at every formatting change.
    const xml = '<a:p><a:r><a:t>Hello </a:t></a:r><a:r><a:t>world</a:t></a:r></a:p>'
    expect(slideToHtml(xml)).toContain('<h2>Hello world</h2>')
  })

  it('says nothing for a slide with no text', () => {
    expect(slideToHtml('<p:sld><p:pic/></p:sld>')).toBe('')
  })
})

describe('EPUB', () => {
  it('finds the OPF from the container', () => {
    expect(opfPath('<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')).toBe(
      'OEBPS/content.opf'
    )
    expect(opfPath('<container/>')).toBeNull()
  })

  it('reads the spine in reading order, not manifest order', () => {
    const opf = `<package><manifest>
        <item id="c2" href="ch2.xhtml"/>
        <item id="c1" href="ch1.xhtml"/>
        <item id="css" href="style.css"/>
      </manifest><spine>
        <itemref idref="c1"/><itemref idref="c2"/>
      </spine></package>`
    expect(spineFiles(opf, 'OEBPS')).toEqual(['OEBPS/ch1.xhtml', 'OEBPS/ch2.xhtml'])
  })

  it('reads a manifest with a namespace prefix, and either kind of quote', () => {
    const opf = `<opf:package><opf:manifest>
        <opf:item id='c1' href='ch1.xhtml'/><opf:item href="ch2.xhtml" id="c2"/>
      </opf:manifest><opf:spine><opf:itemref idref='c1'/><opf:itemref idref="c2"/></opf:spine></opf:package>`
    expect(spineFiles(opf, '')).toEqual(['ch1.xhtml', 'ch2.xhtml'])
  })

  it('reads a manifest link as a link, not as a file name', () => {
    const of = (href: string): string[] =>
      spineFiles(`<manifest><item id="a" href="${href}"/></manifest><spine><itemref idref="a"/></spine>`, 'OEBPS')
    expect(of('ch%201.xhtml')).toEqual(['OEBPS/ch 1.xhtml'])
    expect(of('a&amp;b.xhtml#top')).toEqual(['OEBPS/a&b.xhtml'])
    expect(of('../text/ch1.xhtml')).toEqual(['text/ch1.xhtml'])
    // Not an escape at all: the name is taken as it is written.
    expect(of('100%.xhtml')).toEqual(['OEBPS/100%.xhtml'])
  })

  it('finds a chapter whether the zip spells its name out or escaped', async () => {
    const zip = new AdmZip()
    const add = (name: string, text: string): void => void zip.addFile(name, Buffer.from(text))
    add('META-INF/container.xml', '<container><rootfile full-path="O/b.opf"/></container>')
    add(
      'O/b.opf',
      '<manifest><item id="a" href="ch%201.xhtml"/><item id="b" href="ch%202.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine>'
    )
    add('O/ch 1.xhtml', '<body><p>One</p></body>')
    add('O/ch%202.xhtml', '<body><p>Two</p></body>')
    const file = join(mkdtempSync(join(tmpdir(), 'prism-epub-')), 'a.epub')
    writeFileSync(file, zip.toBuffer())
    expect(await convertDoc(file)).toBe('<p>One</p>\n<hr />\n<p>Two</p>')
  })

  it('takes the body of a chapter and drops its script and style', () => {
    const x = '<html><head><style>p{}</style></head><body><p>Chapter one</p><script>evil()</script></body></html>'
    const body = chapterBody(x)
    expect(body).toContain('<p>Chapter one</p>')
    expect(body).not.toContain('evil()')
  })
})

describe('the sanitiser between a document and the window', async () => {
  it('keeps the structure a reader needs', async () => {
    const html = await sanitizeDoc('<h1>Title</h1><p>Body <strong>bold</strong></p><table><tr><td>1</td></tr></table>')
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<td>1</td>')
  })

  it('strips script, however it is spelled', async () => {
    expect(await sanitizeDoc('<script>alert(1)</script>')).not.toContain('alert')
    expect(await sanitizeDoc('<SCRIPT>alert(1)</SCRIPT>')).not.toContain('alert')
    expect(await sanitizeDoc('<div><script src="x.js"></script></div>')).not.toContain('script')
  })

  it('strips event handlers', async () => {
    const out = await sanitizeDoc('<p onclick="steal()" onerror="steal()">text</p>')
    expect(out).not.toContain('onclick')
    expect(out).not.toContain('steal')
  })

  it('refuses an image that would fetch from anywhere but the document itself', async () => {
    // The converter emits data: URIs; anything else is somebody phoning home.
    expect(await sanitizeDoc('<img src="https://tracker.example/pixel.png">')).not.toContain('tracker')
    expect(await sanitizeDoc('<img src="file:///C:/Windows/win.ini">')).not.toContain('win.ini')
    expect(await sanitizeDoc('<img src="data:image/png;base64,AAAA">')).toContain('data:image/png')
  })

  it('drops iframes, objects and forms outright', async () => {
    expect(await sanitizeDoc('<iframe src="data:text/html,x"></iframe>')).not.toContain('iframe')
    expect(await sanitizeDoc('<object data="x"></object>')).not.toContain('object')
    expect(await sanitizeDoc('<form action="x"><input name="p"></form>')).not.toContain('<form')
  })

  it('filters text that holds half of a surrogate pair', async () => {
    for (const half of ['\uDC00', '\uD800', 'a\uDC00\uDC00b', '\uDFFFx\uD83D']) {
      expect(await sanitizeDoc(`<table><tr><td>before ${half} after</td></tr></table>`)).toContain('after</td>')
    }
  })

  it('drops links: a document must not navigate the viewer', async () => {
    const out = await sanitizeDoc('<a href="javascript:evil()">click</a>')
    expect(out).not.toContain('href')
    expect(out).not.toContain('javascript')
    expect(out).toContain('click') // the words survive; the link does not
  })
})
