import PDFDocument from 'pdfkit'

export type GuideValues = { region: string; externalId: string; principalArn: string }

// The light colours from docs/THEME.md.
const COLOR = {
  bar: '#232f3e',
  accent: '#ff9900',
  link: '#0a5fb0',
  tint: '#f2f3f3',
  text: '#16191f',
  muted: '#545b64',
  line: '#d5dbdb',
  good: '#1d6b22',
  goodTint: '#ebf5ec',
  bad: '#b3261e',
  badTint: '#fbecea',
}
const MARGIN = 50
const WIDTH = 595.28 - MARGIN * 2 // A4
const BOTTOM = 841.89 - 60 // leaves room for the footer
const TEXT_LEFT = MARGIN + 36 // step text starts to the right of its number
const TEXT_WIDTH = WIDTH - 36

// The built-in PDF fonts only cover Latin letters, so never print text the user typed, such as the connection name.
const BODY = 'Helvetica'
const BOLD = 'Helvetica-Bold'
const CODE = 'Courier'

/** A printable version of the setup steps, with this connection's own values filled in. */
export function buildSetupGuide({ region, externalId, principalArn }: GuideValues): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    bufferPages: true, // so page numbers can be added at the end
    info: { Title: 'WhatBroke setup guide', Author: 'WhatBroke' },
  })
  const chunks: Buffer[] = []
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  /** Starts a new page if the next block would not fit on this one. */
  const need = (height: number) => {
    if (doc.y + height > BOTTOM) doc.addPage()
  }
  let bulletLeft = MARGIN
  const heading = (text: string, keepWith = 60) => {
    bulletLeft = MARGIN
    need(keepWith)
    doc.font(BOLD).fontSize(15).fillColor(COLOR.bar).text(text, MARGIN, doc.y, { width: WIDTH })
    doc.moveDown(0.5)
  }
  const stepHeading = (number: number, text: string) => {
    bulletLeft = TEXT_LEFT
    need(90)
    const y = doc.y
    doc.circle(MARGIN + 12, y + 9, 12).fill(COLOR.bar)
    doc
      .font(BOLD)
      .fontSize(12)
      .fillColor('white')
      .text(String(number), MARGIN, y + 5, { width: 24, align: 'center' })
    doc
      .font(BOLD)
      .fontSize(14)
      .fillColor(COLOR.text)
      .text(text, TEXT_LEFT, y + 2, { width: TEXT_WIDTH })
    doc.moveDown(0.4)
  }
  const bullet = (text: string, link?: string) => {
    doc.font(BODY).fontSize(10.5)
    const options = { width: MARGIN + WIDTH - bulletLeft - 14, lineGap: 2 }
    need(doc.heightOfString(text, options) + 4)
    const y = doc.y
    doc.circle(bulletLeft + 3, y + 5, 1.8).fill(COLOR.bar)
    doc.fillColor(link ? COLOR.link : COLOR.text)
    doc.text(text, bulletLeft + 14, y, { ...options, link, underline: link !== undefined })
    doc.y += 4
  }
  const value = (label: string, text: string, note?: string) => {
    const inner = { width: TEXT_WIDTH - 24 }
    doc.font(CODE).fontSize(10)
    const textHeight = doc.heightOfString(text, inner)
    doc.font(BODY).fontSize(9)
    const height = 28 + textHeight + (note ? doc.heightOfString(note, inner) + 4 : 0)
    need(height + 8)
    const y = doc.y
    doc.roundedRect(TEXT_LEFT, y, TEXT_WIDTH, height, 5).fill(COLOR.tint)
    doc
      .font(BOLD)
      .fontSize(9)
      .fillColor(COLOR.bar)
      .text(label, TEXT_LEFT + 12, y + 8, inner)
    doc
      .font(CODE)
      .fontSize(10)
      .fillColor(COLOR.text)
      .text(text, TEXT_LEFT + 12, y + 21, inner)
    if (note)
      doc
        .font(BODY)
        .fontSize(9)
        .fillColor(COLOR.muted)
        .text(note, TEXT_LEFT + 12, y + 24 + textHeight, inner)
    doc.y = y + height + 8
  }

  // Title
  doc.rect(0, 0, 595.28, 114).fill(COLOR.bar)
  doc.rect(0, 114, 595.28, 4).fill(COLOR.accent)
  doc.font(BOLD).fontSize(24).fillColor('white').text('Connect your AWS account', MARGIN, 34)
  doc.font(BODY).fontSize(11.5).text('WhatBroke setup guide: see your server logs in the browser, without SSH.', MARGIN, 68)
  doc.y = 138

  doc.font(BODY).fontSize(10.5).fillColor(COLOR.text)
  doc.text(
    'You will tag your servers, create one limited role in your own AWS account, and paste a code into WhatBroke. ' +
      'You never give us an SSH key, an AWS password or an AWS access key.',
    MARGIN,
    doc.y,
    { width: WIDTH, lineGap: 2 },
  )
  doc.moveDown(0.8)

  // What we can and can't do, side by side
  const column = (WIDTH - 14) / 2
  const lists = [
    {
      title: 'WhatBroke can',
      color: COLOR.good,
      tint: COLOR.goodTint,
      x: MARGIN,
      items: [
        'Read the one log file you choose',
        'Do that only on servers you tag',
        'See basic details, such as name and online status, of servers managed by Systems Manager in this region',
      ],
    },
    {
      title: 'WhatBroke cannot',
      color: COLOR.bad,
      tint: COLOR.badTint,
      x: MARGIN + column + 14,
      items: [
        'Run any other command on your servers',
        'Read a different file, or a server without the tag',
        'Change your files or your AWS settings',
        'Keep access after you delete the stack',
      ],
    },
  ]
  doc.font(BODY).fontSize(10)
  const itemOptions = { width: column - 38, lineGap: 1 }
  const boxHeight = 38 + Math.max(...lists.map((l) => l.items.reduce((h, i) => h + doc.heightOfString(i, itemOptions) + 5, 0)))
  const boxTop = doc.y
  for (const { title, color, tint, x, items } of lists) {
    doc.roundedRect(x, boxTop, column, boxHeight, 6).fill(tint)
    doc
      .font(BOLD)
      .fontSize(11.5)
      .fillColor(color)
      .text(title, x + 14, boxTop + 12, { width: column - 28 })
    let y = boxTop + 32
    for (const item of items) {
      doc.circle(x + 17, y + 5, 1.8).fill(color)
      doc
        .font(BODY)
        .fontSize(10)
        .fillColor(COLOR.text)
        .text(item, x + 26, y, itemOptions)
      y = doc.y + 5
    }
  }
  doc.y = boxTop + boxHeight + 22

  heading('Before you start')
  bullet(`Your servers are Linux EC2 servers in the region ${region}.`)
  bullet('Your app writes its log to a file, and you know the full path of that file.')
  bullet('You are allowed to create CloudFormation stacks and IAM roles in your AWS account.')
  bullet(
    'You downloaded the AWS template (connect-template.json) from the same WhatBroke page as this guide. ' +
      'AWS needs that file. This PDF is only for reading.',
  )
  doc.moveDown(0.8)

  heading('Steps', 130)
  stepHeading(1, 'Prepare your servers')
  bullet('In EC2, open each server you want to see, then its Tags tab, and add this tag:')
  value('Tag', 'WhatBroke = true', 'Capital W and B. The value is lowercase.')
  bullet(
    "The server's own IAM role needs the AWS policy AmazonSSMManagedInstanceCore. If the server has no role, create one " +
      'for EC2 with that policy and attach it.',
  )
  bullet(
    'In Systems Manager, open Fleet Manager and check that the server is listed as Online. After adding a role this can ' +
      'take several minutes.',
  )
  doc.moveDown(0.8)

  stepHeading(2, 'Create the read-only access')
  bullet(
    `Open CloudFormation in ${region}`,
    `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}#/stacks/create`,
  )
  bullet('Choose to upload a template file, and select connect-template.json.')
  bullet('Enter whatbroke as the stack name, then fill in these three values:')
  value('LogPath', '/var/log/myapp/app.log', 'This is an example. Use the full path of your own log file, not a symlink.')
  value('ExternalId', externalId, 'Copy it exactly. It belongs to this connection only.')
  value('WhatBrokePrincipalArn', principalArn, 'Copy it exactly. It is the AWS identity WhatBroke uses.')
  bullet('Continue to the last page, tick the box that allows CloudFormation to create IAM resources, and submit.')
  bullet('Wait until the stack says CREATE_COMPLETE.')
  doc.moveDown(0.8)

  stepHeading(3, 'Paste the connection code')
  bullet(
    "Open the stack's Outputs tab and copy the whole ConnectionCode value. It starts with whatbroke1| and contains no secret.",
  )
  bullet('Paste it into the connection page in WhatBroke and choose Test and connect.')
  bullet('Your tagged servers appear. Choose View log to see the last 200 lines and new lines as they arrive.')
  doc.moveDown(0.8)

  heading('If something goes wrong', 110)
  const problems = [
    [
      'No servers were found',
      'Check the tag, the region, and that the server is Online in Fleet Manager. Then choose Check servers again.',
    ],
    ['AWS refused access', 'Check that the stack finished, and that ExternalId and WhatBrokePrincipalArn were copied exactly.'],
    [
      'The connection code is not valid',
      'Copy the whole ConnectionCode value from the Outputs tab, with nothing missing at either end.',
    ],
    [
      'The log file was not found',
      'Check the path and that your app has started. To change the path, delete the stack, remove this connection in WhatBroke, and connect again.',
    ],
    [
      'The log path goes through a symlink',
      'Use the real path of the file. On the server, readlink -f followed by the path shows it.',
    ],
    ['The server is offline', 'Start the server, and check that it has internet access and its IAM role.'],
  ] as const
  for (const [problem, fix] of problems) {
    const left = 165
    const right = WIDTH - left - 12
    const height = Math.max(
      doc.font(BOLD).fontSize(10).heightOfString(problem, { width: left }),
      doc.font(BODY).fontSize(10).heightOfString(fix, { width: right, lineGap: 1 }),
    )
    need(height + 14)
    const y = doc.y
    doc.font(BOLD).fillColor(COLOR.text).text(problem, MARGIN, y, { width: left })
    doc.font(BODY).text(fix, MARGIN + left + 12, y, { width: right, lineGap: 1 })
    doc
      .moveTo(MARGIN, y + height + 6)
      .lineTo(MARGIN + WIDTH, y + height + 6)
      .lineWidth(0.5)
      .stroke(COLOR.line)
    doc.y = y + height + 13
  }
  doc.moveDown(0.8)

  heading('Remove access at any time', 80)
  bullet('In CloudFormation, delete the whatbroke stack. WhatBroke loses all access to your AWS account.')
  bullet('Then choose Remove on the connection page in WhatBroke.')

  // Footer
  const { count } = doc.bufferedPageRange()
  for (let page = 0; page < count; page++) {
    doc.switchToPage(page)
    doc.page.margins.bottom = 0 // otherwise writing this low adds a page
    doc.font(BODY).fontSize(9).fillColor(COLOR.muted)
    doc.text('WhatBroke is not affiliated with Amazon Web Services.', MARGIN, 805, { width: WIDTH - 80, lineBreak: false })
    doc.text(`Page ${page + 1} of ${count}`, MARGIN + WIDTH - 80, 805, { width: 80, align: 'right', lineBreak: false })
  }
  doc.end()
  return finished
}
