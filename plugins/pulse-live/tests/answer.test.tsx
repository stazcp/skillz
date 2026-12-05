import { expect, test } from 'claude-code/testing'

import { BUSY, PANE, command, paneOn, rowOn } from './draw'
import { REPO, START, TURN, host } from './host'

// A board whose question is a plain yes or no.
const ASKING = {
  ...BUSY,
  needsYou: { question: 'Ship filters behind a flag?', answers: ['Yes, behind a flag', 'no'] },
}
const BUTTONS = '[1: Yes, behind a flag]  [2: no]'
const AS_PERSON = { kind: 'plugin', name: 'pulse-live', asUser: true }

/** The pane's last lines: the question and what stands under it. */
const asked = async ($: Parameters<typeof paneOn>[0]) => {
  const { lines } = await paneOn($)

  return lines.slice(lines.findIndex(line => line.startsWith('Needs you: ')))
}

test('pressing an answer sends exactly that answer as the next prompt, once', async ($, on) => {
  const { prompts } = host(on, { ...REPO, board: JSON.stringify(ASKING) })
  await $.turn.complete(TURN)
  await command($)
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', BUTTONS])

  // The answer as the board wrote it, as the person's own words, and nothing else.
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'answer-1' })
  expect(prompts).toEqual([{ text: 'Yes, behind a flag', origin: AS_PERSON }])

  // The buttons give way to what was sent, so there is nothing to press twice.
  expect(await ui.findAll({ type: 'Button', text: /flag|no/ })).toHaveLength(0)
  await ui.unmount()
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', 'sent: Yes, behind a flag'])

  // The command is told the same, whichever answer it names.
  expect(await command($, 'answer 2')).toBe('Already sent: Yes, behind a flag.')
  expect(await command($, 'answer 1')).toBe('Already sent: Yes, behind a flag.')
  expect(prompts).toHaveLength(1)

  // A turn end with the same question still open leaves it answered.
  await $.turn.complete(TURN)
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', 'sent: Yes, behind a flag'])

  // Nor does a refusal bring the buttons back: asked again while a turn
  // runs, and again once it has ended, the question stays answered.
  await $.turn.start({ text: 'go', turnId: 't2' })
  expect(await command($, 'answer 2')).toBe('Already sent: Yes, behind a flag.')
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect(await command($, 'answer 2')).toBe('Already sent: Yes, behind a flag.')
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', 'sent: Yes, behind a flag'])
  expect(prompts).toHaveLength(1)
})

test('two presses at once send one answer', async ($, on) => {
  const { prompts } = host(on, { ...REPO, board: JSON.stringify(ASKING) })
  await $.turn.complete(TURN)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await Promise.all([ui.press({ key: 'answer-2' }), ui.press({ key: 'answer-2' }), ui.press({ key: 'answer-1' })])
  await ui.unmount()
  expect(prompts).toHaveLength(1)
})

test('/pulse-live answer takes an offered answer by its number or its words, and nothing else', async ($, on) => {
  const { clock, prompts, world } = host(on, { ...REPO, board: JSON.stringify(ASKING) })
  await $.turn.complete(TURN)
  const offers = 'Not an answer the board offers. It offers: 1: Yes, behind a flag, 2: no.'

  // Free text is never sent, however close.
  for (const said of ['3', '0', 'yes', 'maybe later', 'no thanks', '-1']) {
    expect(await command($, `answer ${said}`)).toBe(offers)
  }
  expect(await command($, 'answer')).toBe('Usage: /pulse-live, or /pulse-live answer <number or answer>')
  expect(prompts).toEqual([])

  // By its words, in any case; the board's own spelling is what is sent. A
  // command's hook holds the turn a prompt would wait on, so the answer goes
  // the moment the command has answered.
  expect(await command($, 'answer  YES, behind a flag ')).toBe('sending: Yes, behind a flag')
  expect(prompts).toEqual([])
  await clock.settle()
  expect(prompts).toEqual([{ text: 'Yes, behind a flag', origin: AS_PERSON }])
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', 'sent: Yes, behind a flag'])

  // The question changes underneath: the old answer no longer stands in the
  // way, and only the new answers are offered.
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'Merge now?', answers: ['merge', 'wait'] } })
  await $.turn.complete(TURN)
  expect(await asked($)).toEqual(['Needs you: Merge now?', '[1: merge]  [2: wait]'])
  expect(await command($, 'answer no')).toBe('Not an answer the board offers. It offers: 1: merge, 2: wait.')
  expect(await command($, 'answer 2')).toBe('sending: wait')
  await clock.settle()
  expect(prompts.map(prompt => prompt.text)).toEqual(['Yes, behind a flag', 'wait'])

  // A send that fails after the command has answered says so in the pane.
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'Tag it?', answers: ['tag', 'skip'] } })
  await $.turn.complete(TURN)
  world.isDeaf = true
  expect(await command($, 'answer tag')).toBe('sending: tag')
  await clock.settle()
  expect(await asked($)).toEqual(['Needs you: Tag it?', '[1: tag]  [2: skip]', 'Could not send "tag". Try again.'])
})

test('no answer is sent while a turn runs, and the pane says why', async ($, on) => {
  const { clock, prompts } = host(on, { ...REPO, board: JSON.stringify(ASKING) })
  await $.turn.complete(TURN)
  await $.turn.start({ text: 'carry on', turnId: 't2' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'answer-2' })
  await ui.unmount()
  expect(prompts).toEqual([])
  expect(await asked($)).toEqual([
    'Needs you: Ship filters behind a flag?',
    BUTTONS,
    'A turn is running: answer once it ends.',
  ])
  expect(await command($, 'answer 2')).toBe('A turn is running: answer once it ends.')

  // A subagent's turn is not the conversation's: it neither blocks nor frees.
  await $.turn.complete({ ...TURN, agentId: 'a1' })
  expect(await command($, 'answer 2')).toBe('A turn is running: answer once it ends.')

  // The turn ends: the reason goes, the buttons stand, and a press sends.
  await $.turn.complete({ ...TURN, turnId: 't2' })
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', BUTTONS])
  await $.turn.start({ text: 'x', turnId: 't3', agentId: 'a2' })
  expect(await command($, 'answer 2')).toBe('sending: no')
  await clock.settle()
  expect(prompts).toEqual([{ text: 'no', origin: AS_PERSON }])
})

test('a turn end this mod missed does not leave every answer refused', async ($, on) => {
  const { clock, prompts, world } = host(on, { ...REPO, board: JSON.stringify(ASKING) })
  await $.turn.complete(TURN)

  // The turn starts, and its end is never heard (the mod was off for it).
  await $.turn.start({ text: 'go', turnId: 't2' })
  const busy = 'A turn is running: answer once it ends.'
  expect(await command($, 'answer 2')).toBe(busy)

  // Loaded again by an engine that does not say what the session is doing,
  // or that says it is busy, what is kept stands.
  await $.session.start(START)
  expect(await command($, 'answer 2')).toBe(busy)
  world.doing = 'busy'
  await $.session.start(START)
  expect(await command($, 'answer 2')).toBe(busy)

  // One that says the session is idle settles it.
  world.doing = 'idle'
  await $.session.start(START)
  expect(await command($, 'answer 2')).toBe('sending: no')
  await clock.settle()
  expect(prompts.map(prompt => prompt.text)).toEqual(['no'])
})

test('an answer that could not be sent says so and can be pressed again', async ($, on) => {
  const { prompts, world } = host(on, { ...REPO, board: JSON.stringify(ASKING), isDeaf: true })
  await $.turn.complete(TURN)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'answer-2' })
  expect(prompts).toEqual([])
  expect((await ui.find({ type: 'Text', text: /Could not send/ }))?.text).toBe('Could not send "no". Try again.')
  expect(await ui.findAll({ type: 'Button', text: /flag|no/ })).toHaveLength(2)

  world.isDeaf = false
  await ui.press({ key: 'answer-2' })
  await ui.unmount()
  expect(prompts).toEqual([{ text: 'no', origin: AS_PERSON }])
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', 'sent: no'])
})

test("a question is only answered by the chat whose record holds it", async ($, on) => {
  const { clock, prompts, world } = host(on, { ...REPO, board: JSON.stringify(ASKING) })
  await $.turn.complete(TURN)
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', BUTTONS])

  // Another chat takes the process's place while the old record is still
  // what is kept (a write that slipped past the chat's end, say): its
  // question is not this chat's to answer, by button or by command.
  world.sessionId = 's-0002'
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'answer-1' })
  await ui.unmount()
  const nothing = 'Nothing to answer: the board has no question with answers to pick from.'
  expect(await command($, 'answer 1')).toBe(nothing)
  await clock.settle()
  expect(prompts).toEqual([])
})

test('a prompt the engine refuses once is sent once, and one it keeps refusing is not', async ($, on) => {
  const { prompts, world } = host(on, { ...REPO, board: JSON.stringify(ASKING), refusals: 1 })
  await $.turn.complete(TURN)

  // An engine from before a prompt could carry the person's act refuses the
  // first call; the answer then goes without it, and only once.
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'answer-1' })
  await ui.unmount()
  expect(prompts).toEqual([{ text: 'Yes, behind a flag', origin: AS_PERSON }])
  expect(await asked($)).toEqual(['Needs you: Ship filters behind a flag?', 'sent: Yes, behind a flag'])

  // Refused both ways, nothing is sent and the buttons are back.
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'Merge now?', answers: ['merge', 'wait'] } })
  await $.turn.complete(TURN)
  world.refusals = 2
  const again = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await again.press({ key: 'answer-1' })
  await again.unmount()
  expect(prompts).toHaveLength(1)
  expect(await asked($)).toEqual(['Needs you: Merge now?', '[1: merge]  [2: wait]', 'Could not send "merge". Try again.'])
})

test('a question with no answers to pick from has no buttons', async ($, on) => {
  const { prompts, world } = host(on, REPO)
  const nothing = 'Nothing to answer: the board has no question with answers to pick from.'

  // No answers listed, or only blank ones: the question alone.
  for (const answers of [[], ['', '  ']]) {
    world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'What should it be called?', answers } })
    await $.turn.complete(TURN)
    expect(await asked($)).toEqual(['Needs you: What should it be called?'])
    expect(await command($, 'answer 1')).toBe(nothing)
  }

  // No question at all, no board, no record.
  world.board = JSON.stringify({ ...ASKING, needsYou: undefined })
  await $.turn.complete(TURN)
  expect(await command($, 'answer yes')).toBe(nothing)
  world.board = undefined
  await $.turn.complete(TURN)
  expect(await command($, 'answer 1')).toBe(nothing)
  expect(prompts).toEqual([])
})

test('answers past nine are pressed by pointer, and a number names a place, never an answer', async ($, on) => {
  const { clock, prompts, world } = host(on, REPO)
  const answers = Array.from({ length: 11 }, (_, i) => `option ${i + 1}`)
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'Which?', answers } })
  await $.turn.complete(TURN)

  // Nine digits to press by; past them a button is pressed by pointer or
  // named to the command.
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const buttons = await ui.findAll({ type: 'Button', text: /option/ })
  expect(buttons.map(button => button.props.hotkey)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', undefined, undefined])
  await ui.press({ key: 'answer-11' })
  await ui.unmount()
  expect(prompts.map(prompt => prompt.text)).toEqual(['option 11'])

  // Where the answers are numbers themselves, a number typed is still the
  // place the pane gives it: `3` is the third button, not the answer "3".
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'How many?', answers: ['3', '5', '10'] } })
  await $.turn.complete(TURN)
  expect(await asked($)).toEqual(['Needs you: How many?', '[1: 3]  [2: 5]  [3: 10]'])
  expect(await command($, 'answer 10')).toBe('Not an answer the board offers. It offers: 1: 3, 2: 5, 3: 10.')
  expect(await command($, 'answer 3')).toBe('sending: 10')
  await clock.settle()
  expect(prompts.at(-1)?.text).toBe('10')
})

test('an answer too long to show whole on its button is not offered', async ($, on) => {
  const { clock, prompts, world } = host(on, REPO)
  // Forty cells fit; one more would be cut on the button and sent in full.
  const fits = 'Yes, behind a flag, for the beta group x'
  const long = `Yes, behind a flag ${'and also something nobody would read '.repeat(2)}`
  expect([...fits]).toHaveLength(40)
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'Ship?', answers: [fits, `${fits}y`, long, '検索を作り直して、それから全部を公開する。はい'] } })
  await $.turn.complete(TURN)
  expect(await asked($)).toEqual([
    'Needs you: Ship?',
    `[1: ${fits}]`,
    '3 answers not offered: too long for a button, or not safe to send as a prompt.',
  ])
  expect(await command($, `answer ${long}`)).toBe(`Not an answer the board offers. It offers: 1: ${fits}.`)
  expect(await command($, 'answer 1')).toBe(`sending: ${fits}`)
  await clock.settle()
  expect(prompts.map(prompt => prompt.text)).toEqual([fits])
})

test('an answer the prompt would read as more than words is never offered', async ($, on) => {
  const { clock, prompts, world } = host(on, REPO)
  const unsafe = [
    '!rm -rf build',
    '/clear',
    '  /compact now',
    '# remember this',
    'two\nlines',
    'tab\there',
    'bell\u0007',
    'esc\u001b[31m',
    'c1\u0085',
    'line\u2028sep',
    'para\u2029sep',
    'rtl\u202eoverride',
    'isolate\u2066x\u2069',
    'mark\u200f',
    // What a person cannot see on a button: it would go out with the answer.
    'Yes\u{e0061}\u{e006e}\u{e0064}',
    'Yes\u200b',
    '\u2060/clear',
    'ok\u{e0101}',
    'ok\ufe0f',
    'soft\u00adhyphen',
    'bom\ufeff',
    'private\ue000',
    // A space of any kind before the mark that opens a command.
    '\u3000/compact',
    '\u00a0!ls',
  ]
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'Run it?', answers: ['yes', ...unsafe, 'no (keep #1)'] } })
  await $.turn.complete(TURN)

  // Only the plain ones get a button, numbered among themselves, and the
  // pane says the rest were held back. A mark inside an answer is fine.
  expect(await asked($)).toEqual([
    'Needs you: Run it?',
    '[1: yes]  [2: no (keep #1)]',
    '24 answers not offered: too long for a button, or not safe to send as a prompt.',
  ])

  // The command offers no more than the pane does, by words or by number.
  const offers = 'Not an answer the board offers. It offers: 1: yes, 2: no (keep #1).'
  for (const said of ['!rm -rf build', '/clear', '# remember this', 'Yes\u200b', '3', '25']) {
    expect(await command($, `answer ${said}`)).toBe(offers)
  }
  await clock.settle()
  expect(prompts).toEqual([])
  expect(await command($, 'answer 2')).toBe('sending: no (keep #1)')
  await clock.settle()
  expect(prompts.map(prompt => prompt.text)).toEqual(['no (keep #1)'])

  // With every answer held back there is nothing to press or to name.
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: 'Run it?', answers: ['/clear'] } })
  await $.turn.complete(TURN)
  expect(await asked($)).toEqual([
    'Needs you: Run it?',
    '1 answer not offered: too long for a button, or not safe to send as a prompt.',
  ])
  expect(await command($, 'answer 1')).toBe('Nothing to answer: the board has no question with answers to pick from.')
})

test('the row says how to answer when there is room for it', async ($, on) => {
  const made = host(on, { ...REPO, board: JSON.stringify(ASKING) })
  const { world } = made
  await $.turn.complete(TURN)
  const row = '◆ lumen  Search rework  ✔3 ▶1 ✖1 ·1  needs you: Ship filters behind a flag?'

  expect(await rowOn($, { bodyColumns: 98 })).toBe(`${row}  /pulse-live to answer`)
  // One cell short, the question is not cut to make room for it.
  expect(await rowOn($, { bodyColumns: 97 })).toBe(row)

  // Once answered, the row no longer says how.
  const { clock } = made
  expect(await command($, 'answer 1')).toBe('sending: Yes, behind a flag')
  await clock.settle()
  expect(await rowOn($, { bodyColumns: 120 })).toBe(row)

  // No answers to pick from, nothing to say about answering.
  world.board = JSON.stringify({ ...ASKING, needsYou: { question: ASKING.needsYou.question, answers: [] } })
  await $.turn.complete(TURN)
  expect(await rowOn($, { bodyColumns: 120 })).toBe(row)
})
