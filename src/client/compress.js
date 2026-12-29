const usesLoginOptions = require('../loginOptionsSupport')

module.exports = function (client) {
  client.once('compress', packet => {
    if (usesLoginOptions(client.version)) client.pendingCompressionThreshold = packet.threshold
    else onCompressionRequest(packet)
  })
  client.on('set_compression', onCompressionRequest)

  function onCompressionRequest (packet) {
    client.compressionThreshold = packet.threshold
  }
  // TODO: refactor with transforms/compression.js -- enable it here
}
