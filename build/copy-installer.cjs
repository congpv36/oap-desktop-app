const { copyFileSync } = require('fs')
const { join } = require('path')

exports.default = async ({ outDir, artifactPaths, configuration }) => {
  const installer = artifactPaths.find((file) => file.endsWith('.exe'))
  if (installer) {
    copyFileSync(installer, join(outDir, `${configuration.productName}.exe`))
  }
  return []
}
