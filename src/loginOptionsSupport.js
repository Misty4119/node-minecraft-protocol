const minecraftData = require('minecraft-data')

// Protocol numbers can't be compared here, snapshot numbers sort above every release
module.exports = version => minecraftData(version).version['>=']('26.4.1')
