/* eslint-env mocha */
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createSerializer, createDeserializer } = require('../src/transforms/serializer')
const crypto = require('node:crypto')
const { sessionKeys } = require('../src/transforms/sessionKeys')
const minecraft = require('../src/datatypes/minecraft')

for (const version of ['26.4.1']) {
  describe(`${version}v wire codecs`, () => {
    for (const compiled of [true, false]) {
      function check (state, toClient, name, params, hex) {
        const options = { version, state, compiled }
        const ser = createSerializer({ ...options, isServer: toClient })
        const des = createDeserializer({ ...options, isServer: !toClient })
        const buffer = Buffer.from(hex, 'hex')
        const decoded = des.parsePacketBuffer(buffer)
        assert.equal(decoded.metadata.size, buffer.length)
        assert.equal(decoded.data.name, name)
        assert.deepEqual(ser.createPacketBuffer({ name, params }), buffer)
        assert.deepEqual(ser.createPacketBuffer(decoded.data), buffer)
        return decoded.data.params
      }

      it(`reads flat and stepped entity motion with compiled=${compiled}`, () => {
        const linear = { onGround: true, steps: [{ ticks: 0, dX: -2, dY: 1, dZ: 3 }] }
        const stepped = { onGround: false, startImmediately: true, steps: [{ ticks: 2, dX: 7, dY: -2, dZ: 4 }, { ticks: 128, dX: 0, dY: 5, dZ: -1 }] }
        const flat = { entityId: 42, move: linear }
        const rotated = { entityId: 42, move: stepped, yaw: -5, pitch: 1 }
        assert.deepEqual(check('play', true, 'rel_entity_move', flat, '372a01fffe00010003'), flat)
        assert.deepEqual(check('play', true, 'entity_move_look', rotated, '382a0401020007fffe0004800100000005fffffb01'), rotated)
      })

      it(`reads captured villager metadata with compiled=${compiled}`, () => {
        const params = {
          entityId: 384,
          metadata: [
            { key: 9, type: 'float', value: 20 },
            { key: 21, type: 'villager_data', value: { villagerType: 2, villagerProfession: 4, level: 1 } },
            { key: 22, type: 'boolean', value: true }
          ]
        }
        assert.deepEqual(check('play', true, 'entity_metadata', params, '668003090341a000001512020401160801ff'), params)
      })

      it(`writes game rules the way vanilla does with compiled=${compiled}`, () => {
        // ServerboundSetGameRulePacket.STREAM_CODEC output for keep_inventory (18) and random_tick_speed (40).
        const entries = [{ ruleId: 18, value: 'true' }, { ruleId: 40, value: '300' }]
        const hex = '3a021204747275652803333030'
        assert.deepEqual(check('play', false, 'set_game_rule', { entries }, hex), { entries })
      })

      it(`reads connection-option messages with compiled=${compiled}`, () => {
        check('login', true, 'compress', { threshold: 256 }, '038002')
        check('login', true, 'apply_options', { options: 1 }, '0601')
        check('login', false, 'options_applied', {}, '05')
      })
    }
  })
}

describe('26.4 protocol login options', () => {
  it('defers compression until login options are applied for protocol 778 and 779', () => {
    for (const [version, protocolVersion] of [['26.4', 778], ['26.4.1', 779]]) {
      const client = new EventEmitter()
      Object.assign(client, { version, protocolVersion, state: 'login' })
      const writes = []
      client.write = (name, params) => writes.push([name, params, client.compressionThreshold])
      require('../src/client/play')(client, {})
      require('../src/client/compress')(client, { protocolVersion })

      client.emit('compress', { threshold: 256 })
      assert.equal(client.compressionThreshold, undefined, `${version} should hold compression until login options apply`)

      client.emit('success', { username: 'Player', uuid: '00000000-0000-0000-0000-000000000001', options: 2 })
      assert.equal(client.compressionThreshold, 256, `${version} should activate compression after login options apply`)
      assert.deepEqual(writes.map(([name]) => name), ['login_acknowledged', 'settings'])
    }
  })
})

describe('26.4.1 connection', () => {
  it('encodes signed VarLong metadata and game ticks beyond 32 bits', () => {
    const [read, write, sizeOf] = minecraft.varlong
    for (const [value, hex] of [[-20, 'ecffffffffffffffff01'], [2 ** 32, '8080808010'], [2n ** 60n, '808080808080808010']]) {
      const expected = Buffer.from(hex, 'hex')
      const buffer = Buffer.alloc(3 + sizeOf(value))
      assert.equal(write(value, buffer, 3), buffer.length)
      assert.deepEqual(buffer.subarray(3), expected)
      assert.deepEqual(read(buffer, 3), { value, size: expected.length })
    }
  })

  it('distinguishes a 26.3 stepped move from the 26.4.1 form', () => {
    const data = Buffer.from('03040005fffa0007', 'hex')
    const result = minecraft.entityDelta[0](data, 0)
    assert.deepEqual(result.value, { onGround: true, steps: [{ ticks: 4, dX: 5, dY: -6, dZ: 7 }] })
    assert.equal(result.size, data.length)
    assert.throws(() => minecraft.entityDeltaV2[0](data, 0), /Incomplete/)
  })

  it('sends plain login acknowledgement and compresses configuration settings', () => {
    const client = new EventEmitter()
    client.version = '26.4.1'
    client.state = 'login'
    const writes = []
    client.write = (name) => writes.push([name, client.state, client.compressionThreshold])
    require('../src/client/play')(client, {})
    require('../src/client/compress')(client, { protocolVersion: 779 })
    client.emit('compress', { threshold: 256 })
    assert.equal(client.compressionThreshold, undefined)
    client.emit('success', { username: 'Player', uuid: '00000000-0000-0000-0000-000000000001', options: 2 })
    assert.deepEqual(writes, [['login_acknowledged', 'login', undefined], ['settings', 'configuration', 256]])
  })

  it('sends a serializable particle status when entering configuration', () => {
    for (const [version, clientSettings, expected] of [
      ['1.21.3', {}, 'all'],
      ['26.4.1', {}, 'all'],
      ['26.4.1', { particleStatus: 'minimal' }, 'minimal']
    ]) {
      const client = new EventEmitter()
      Object.assign(client, { version, state: 'login' })
      const serializer = createSerializer({ version, state: 'configuration', compiled: true, isServer: false })
      const deserializer = createDeserializer({ version, state: 'configuration', compiled: true, isServer: true })
      let settings
      client.write = (name, params) => {
        if (name === 'settings') {
          const buffer = serializer.createPacketBuffer({ name, params })
          settings = deserializer.parsePacketBuffer(buffer).data.params
        }
      }
      require('../src/client/play')(client, { clientSettings })
      client.emit('success', { username: 'Player', uuid: '00000000-0000-0000-0000-000000000001', options: 0 })
      assert.equal(settings.particleStatus, expected, `${version} should use the configured particle status`)
    }
  })

  // Snapshots carry protocol numbers above every release, 21w07a is 1073741839.
  for (const [version, protocolVersion] of [['21w07a', 1073741839], ['26.2', 776], ['26.3', 777]]) {
    it(`keeps the old login exchange on ${version}`, async () => {
      const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'der' } })
      const client = new EventEmitter()
      Object.assign(client, { version, username: 'Player', setEncryption () {} })
      const written = new Promise(resolve => { client.write = (name, params) => resolve({ name, params }) })
      const options = { protocolVersion }
      require('../src/client/compress')(client, options)
      require('../src/client/encrypt')(client, options)
      client.emit('compress', { threshold: 256 })
      assert.equal(client.compressionThreshold, 256)
      client.emit('encryption_begin', { publicKey, serverId: '-', verifyToken: Buffer.alloc(4) })
      const { name, params } = await written
      assert.equal(name, 'encryption_begin')
      assert.equal(params.sharedSecret.length, 128)
    })
  }

  for (const [version, protocolVersion, threshold] of [['21w07a', 1073741839, 256], ['26.2', 776, 256], ['26.3', 777, 256], ['26.4', 778, undefined], ['26.4.1', 779, undefined]]) {
    it(`sends the login success of ${version} with compression threshold ${threshold}`, () => {
      const { supportFeature } = require('minecraft-data')(version)
      const client = new EventEmitter()
      Object.assign(client, { version, protocolVersion, supportFeature, registerChannel () {} })
      const writes = []
      client.write = (name, params) => writes.push({ name, params, compressionThreshold: client.compressionThreshold })
      const server = { onlineModeExceptions: {}, playerCount: 0, emit () {} }
      require('../src/server/login')(client, server, { 'online-mode': false, kickTimeout: 1000 })
      client.emit('login_start', { username: 'Player' })
      assert.deepEqual(writes.slice(0, 2).map(({ name, compressionThreshold }) => [name, compressionThreshold]), [['compress', undefined], ['success', threshold]])
      const success = writes[1].params
      if (threshold === undefined) {
        assert.equal(success.options, 2, `${version} should request login compression options`)
        const serializer = createSerializer({ version, state: 'login', compiled: true, isServer: true })
        const deserializer = createDeserializer({ version, state: 'login', compiled: true, isServer: false })
        const encoded = serializer.createPacketBuffer({ name: 'success', params: success })
        const decoded = deserializer.parsePacketBuffer(encoded).data.params
        assert.equal(decoded.options, 2, `${version} success options should survive protocol encoding`)
        client.emit('login_acknowledged')
        assert.equal(client.compressionThreshold, 256, `${version} should enable compression after acknowledgement`)
      } else {
        assert.equal(success.options, undefined, `${version} should keep the legacy login exchange`)
      }
      client.emit('end')
    })
  }

  for (const [version, protocolVersion] of [['26.4', 778], ['26.4.1', 779]]) {
    it(`acknowledges an X25519 key exchange before activating encryption on ${version}`, () => {
      const serverPair = require('../src/transforms/sessionKeys').keyPair()
      const client = new EventEmitter()
      Object.assign(client, { version, username: 'Player' })
      const writes = []
      client.write = (name, params) => writes.push({ name, params, encrypted: !!client.cipher })
      client.setEncryptionStreams = (cipher, decipher) => Object.assign(client, { cipher, decipher })
      require('../src/client/encrypt')(client, { protocolVersion })
      require('../src/client/play')(client, {})
      client.emit('encryption_begin', { publicKey: serverPair.publicKey, serverId: 'server', salt: 42n, shouldAuthenticate: false })
      assert.equal(writes[0].name, 'encryption_begin')
      const { publicKey, signature } = writes[0].params
      const server = sessionKeys(serverPair, serverPair.publicKey, publicKey, 'server', 'Player', 42n, protocolVersion, false, true)
      assert.deepEqual(signature, server.signature)
      client.emit('apply_options', { options: 1 })
      assert.deepEqual(writes[1], { name: 'options_applied', params: {}, encrypted: false })
      const cleartext = Buffer.from('login')
      assert.deepEqual(server.decipher.update(client.cipher.update(cleartext)), cleartext)
      assert.deepEqual(client.decipher.update(server.cipher.update(cleartext)), cleartext)
    })
  }

  it('matches the upstream protocol 778 session-key reference vector', () => {
    // RFC 7748 section 6.1 X25519 keys. Expected digests and ciphertext
    // were computed independently with Python hashlib and OpenSSL.
    function pair (raw) {
      const key = Buffer.from('302e020100300506032b656e04220420' + raw, 'hex')
      const privateKey = crypto.createPrivateKey({ key, type: 'pkcs8', format: 'der' })
      return { privateKey, publicKey: crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' }) }
    }
    const server = pair('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a')
    const client = pair('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb')
    const params = [server.publicKey, client.publicKey, 'server', 'Player', -15n, 778, true]
    const a = sessionKeys(server, ...params, true)
    const b = sessionKeys(client, ...params, false)
    assert.deepEqual(a.signature, b.signature)
    assert.equal(a.signature.toString('hex'), 'da65508262eb960e7189602ec37c2ace3f7c3236cc254254908cf1af1d38f8c2')
    assert.equal(a.serverId, 'Q7BVKJ7SBEA43KASGE3N63Q42S8ISTUKG1BCS7PU')
    assert.equal(a.serverId, b.serverId)
    const plain = Buffer.from('connection options')
    const serverWire = a.cipher.update(plain)
    const clientWire = b.cipher.update(plain)
    assert.equal(serverWire.toString('hex'), '153bf7b38efeb2e3419415b411219970838d')
    assert.equal(clientWire.toString('hex'), 'cacce635f1adead8d6e701469283c7429f46')
    assert.deepEqual(b.decipher.update(serverWire), plain)
    assert.deepEqual(a.decipher.update(clientWire), plain)
  })
})
