import { app } from './app.js'
import { config, validateEnvironment } from './config.js'
import { connectDatabase } from './db.js'
import mongoose from 'mongoose'

try {
  validateEnvironment()
  await connectDatabase()
  const server = app.listen(config.port, () => console.info(`EstateHub API listening on port ${config.port}`))
  let shuttingDown = false
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      if (shuttingDown) return
      shuttingDown = true
      console.info(`Received ${signal}; closing the API server.`)
      const timeout = setTimeout(() => {
        console.error('The API server did not close before the shutdown deadline.')
        process.exit(1)
      }, 10_000)
      timeout.unref()
      server.close((error) => {
        clearTimeout(timeout)
        if (error) {
          console.error('Unable to close the API server:', error.name)
          process.exitCode = 1
        }
        void mongoose.disconnect().catch((disconnectError: unknown) => {
          console.error('Unable to disconnect from MongoDB:', disconnectError instanceof Error ? disconnectError.name : 'UnknownError')
          process.exitCode = 1
        })
      })
    })
  }
} catch (error) {
 console.error(
  'Unable to start EstateHub API:',
  error instanceof Error ? error.message : error
)
  process.exitCode = 1
}
