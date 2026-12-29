/* eslint-env mocha */
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const nbt = require('prismarine-nbt')
const { createSerializer, createDeserializer } = require('../src/transforms/serializer')

describe('26.4.1 action bar client event', () => {
  for (const compiled of [true, false]) {
    it(`maps the action_bar packet to systemChat with compiled=${compiled}`, () => {
      const mcData = require('minecraft-data')('26.4.1')
      assert.equal(mcData.supportFeature('chatPacketsUseNbtComponents'), true)

      const text = nbt.comp({ text: nbt.string('Action bar test'), color: nbt.string('gold') })
      const packet = createSerializer({ version: '26.4.1', state: 'play', isServer: true, compiled })
        .createPacketBuffer({ name: 'action_bar', params: { text } })
      const decoded = createDeserializer({ version: '26.4.1', state: 'play', compiled })
        .parsePacketBuffer(packet).data

      assert.equal(decoded.name, 'action_bar')
      assert.deepEqual(decoded.params.text, { type: 'compound', value: text.value })

      const client = new EventEmitter()
      client.version = '26.4.1'
      require('../src/client/chat')(client, {})

      let event
      client.on('systemChat', data => { event = data })
      client.emit(decoded.name, decoded.params)

      assert.deepEqual(event, {
        positionId: 2,
        formattedMessage: '{"text":"Action bar test","color":"gold"}'
      })
      assert.equal(client._lastChatHistory.length, 1)
      assert.equal(client._lastChatHistory[0].type, 2)
      assert.deepEqual(client._lastChatHistory[0].message, { decorated: decoded.params.text })
    })
  }
})
