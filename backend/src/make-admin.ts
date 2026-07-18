import { AppDataSource } from '../data-source'
import { User } from './users/user.entity'

async function makeAdmin() {
  const email = process.argv[2]?.trim().toLowerCase()
  if (!email) {
    console.error('Usage: npm run make-admin -- <email>')
    process.exitCode = 1
    return
  }

  await AppDataSource.initialize()
  try {
    const users = AppDataSource.getRepository(User)
    const user = await users.findOne({ where: { email } })
    if (!user) {
      console.error(`User with email ${email} not found.`)
      process.exitCode = 1
      return
    }

    user.role = 'admin'
    await users.save(user)
    console.log(`User ${email} is now admin.`)
  } finally {
    await AppDataSource.destroy()
  }
}

makeAdmin().catch((error) => {
  console.error('Failed to update user role', error)
  process.exitCode = 1
})
