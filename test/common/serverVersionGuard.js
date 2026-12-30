const ALLOWED_SERVER_TEST_VERSIONS = Object.freeze(['1.8.8', '26.3', '26.4', '26.4.1'])
const allowedVersions = new Set(ALLOWED_SERVER_TEST_VERSIONS)

function getServerTestVersions (selection, supportedVersions) {
  if (typeof selection !== 'string' || selection.trim() === '') {
    throw new Error(`MC_TEST_VERSIONS is required. Allowed versions: ${ALLOWED_SERVER_TEST_VERSIONS.join(', ')}`)
  }

  if (!Array.isArray(supportedVersions)) {
    throw new TypeError('supportedVersions must be an array')
  }

  const selectedVersions = selection.split(',').map(version => version.trim())
  if (selectedVersions.some(version => version === '')) {
    throw new Error('MC_TEST_VERSIONS must be a comma-separated list without empty entries')
  }

  if (new Set(selectedVersions).size !== selectedVersions.length) {
    throw new Error('MC_TEST_VERSIONS must not contain duplicate versions')
  }

  for (const version of selectedVersions) {
    if (!allowedVersions.has(version)) {
      throw new Error(`MC_TEST_VERSIONS contains a version outside the approved server test set. Allowed versions: ${ALLOWED_SERVER_TEST_VERSIONS.join(', ')}`)
    }
    if (!supportedVersions.includes(version)) {
      throw new Error('MC_TEST_VERSIONS contains a version unavailable in this minecraft-data checkout')
    }
  }

  return selectedVersions
}

module.exports = {
  ALLOWED_SERVER_TEST_VERSIONS,
  getServerTestVersions
}
