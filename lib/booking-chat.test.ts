import { describe, expect, it } from 'vitest'

import { chatRecipient, chatterText, slackPing } from './booking-chat'

const BOOKER = '005000000000001AAA'
const BUILDER = '005000000000002AAA'
const LIAISON = '005000000000003AAA'

describe('chatRecipient', () => {
  it('pings the builder when the booker writes, and the booker otherwise', () => {
    expect(chatRecipient({ posterId: BOOKER, assigneeId: BOOKER, tripOwnerId: BUILDER })).toBe(BUILDER)
    expect(chatRecipient({ posterId: BUILDER, assigneeId: BOOKER, tripOwnerId: BUILDER })).toBe(BOOKER)
    expect(chatRecipient({ posterId: LIAISON, assigneeId: BOOKER, tripOwnerId: BUILDER })).toBe(BOOKER)
  })
  it('matches 15- and 18-character ids and pings nobody when the other side is missing', () => {
    expect(chatRecipient({ posterId: BOOKER.slice(0, 15), assigneeId: BOOKER, tripOwnerId: BUILDER })).toBe(BUILDER)
    expect(chatRecipient({ posterId: BUILDER, assigneeId: null, tripOwnerId: BUILDER })).toBeNull()
    expect(chatRecipient({ posterId: BOOKER, assigneeId: BOOKER, tripOwnerId: null })).toBeNull()
  })
})

describe('slackPing', () => {
  it('quotes the message and links to the task', () => {
    expect(
      slackPing({ from: 'Giulia', client: 'Adams', line: 'Venice walking tour', serviceDate: 'May 4, 2027', text: 'Hotel pickup or <Rialto>?', url: 'https://app/x' }),
    ).toBe('*Giulia* wrote about *Adams · Venice walking tour · May 4, 2027*:\n> Hotel pickup or &lt;Rialto&gt;?\n<https://app/x|Open the task to reply>')
  })
})

describe('chatterText', () => {
  it('turns a rich Chatter body into plain text', () => {
    expect(chatterText('<p>Ciao&nbsp;Derek</p><p>Tom &amp; Ann</p>')).toBe('Ciao Derek\nTom & Ann')
  })
})
