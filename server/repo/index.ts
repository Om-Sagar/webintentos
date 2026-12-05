import { FileRepo } from './file'
import { MongoRepo } from './mongo'
import type { Repo } from './types'
import { env } from '../env'
import { seedRepo } from '../seed'

export async function openRepo(): Promise<Repo> {
  if (env.mongoUri) {
    const repo = new MongoRepo()
    try {
      await repo.init()
      console.log('[db] connected to MongoDB')
      await seedRepo(repo)
      return repo
    } catch (error) {
      console.warn(
        `[db] MongoDB unavailable (${(error as Error).message}). Falling back to the file store.`,
      )
      await repo.close().catch(() => undefined)
    }
  } else {
    console.warn('[db] MONGODB_URI is not set. Using the file store at server/.data/db.json.')
  }

  const repo = new FileRepo()
  await repo.init()
  await seedRepo(repo)
  return repo
}
