/* eslint-env mocha */

const assert = require('node:assert/strict')
const { ALLOWED_SERVER_TEST_VERSIONS, getServerTestVersions } = require('./common/serverVersionGuard')

describe('server test version guard', function () {
  const supportedVersions = [...ALLOWED_SERVER_TEST_VERSIONS, '1.7.10', '1.20.4']

  it('selects only explicitly requested approved versions', function () {
    assert.deepEqual(getServerTestVersions('26.4.1, 1.8.8', supportedVersions), ['26.4.1', '1.8.8'])
  })

  it('rejects a missing selection before a server suite can be registered', function () {
    assert.throws(() => getServerTestVersions(undefined, supportedVersions), /MC_TEST_VERSIONS is required/)
  })

  it('rejects empty or malformed selections', function () {
    assert.throws(() => getServerTestVersions('', supportedVersions), /MC_TEST_VERSIONS is required/)
    assert.throws(() => getServerTestVersions('26.4.1,', supportedVersions), /empty entries/)
    assert.throws(() => getServerTestVersions('26.4.1,,26.4', supportedVersions), /empty entries/)
  })

  it('rejects duplicate versions', function () {
    assert.throws(() => getServerTestVersions('26.4.1,26.4.1', supportedVersions), /duplicate versions/)
  })

  it('rejects versions outside the approved test set', function () {
    assert.throws(() => getServerTestVersions('1.7.10', supportedVersions), /outside the approved server test set/)
  })

  it('rejects approved versions that are unavailable in the checkout', function () {
    assert.throws(() => getServerTestVersions('26.4.1', ['1.8.8', '26.3', '26.4']), /unavailable in this minecraft-data checkout/)
  })
})
