import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { ValidationPipe } from '@nestjs/common'
import { AppModule } from './app.module'
import * as express from 'express'
import { join } from 'path'
import * as fs from 'fs'
import helmet from 'helmet'
import { RequestIdMiddleware } from './shared/http/request-id.middleware'
import { AllExceptionsFilter } from './shared/errors/all-exceptions.filter'
import { winstonConfig } from './shared/config/winston.config'
import { resolveUploadsRootDir } from './shared/config/uploads-path'

async function bootstrap() {
  const logger = winstonConfig

  // CORS configuration
  const allowedOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
    : ['http://localhost:3000', 'http://localhost:4000']

  const app = await NestFactory.create(AppModule, {
    logger: winstonConfig,
    cors: {
      origin: allowedOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
    },
  })

  app.getHttpAdapter().getInstance().set('trust proxy', 1)
  app.use(helmet())

  // Request correlation
  app.use(new RequestIdMiddleware().use)
  app.useGlobalFilters(new AllExceptionsFilter())

  // Local uploads are disabled by default. Images are stored in Object Storage.
  // You may enable local /uploads serving for backward compatibility by setting:
  // ENABLE_LOCAL_UPLOADS=true
  if ((process.env.ENABLE_LOCAL_UPLOADS || '').toLowerCase() === 'true') {
    const uploadsDir = resolveUploadsRootDir()
    const productsDir = join(uploadsDir, 'products')
    const staticDir = join(uploadsDir, 'static')

    if (!fs.existsSync(productsDir)) fs.mkdirSync(productsDir, { recursive: true })
    if (!fs.existsSync(staticDir)) fs.mkdirSync(staticDir, { recursive: true })

    // Раздаём /uploads/... из реальной папки uploads
    app.use('/uploads', express.static(uploadsDir))
    logger.log(`Static uploads dir: ${uploadsDir}`)
  }

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true, // Changed to true for better security
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  )

  const port = process.env.PORT || 4000
  await app.listen(port)
  
  logger.log(`🚀 Souvenir Shop backend is running on http://localhost:${port}`)
  logger.log(`📝 Environment: ${process.env.NODE_ENV || 'development'}`)
  logger.log(`💾 Database: ${process.env.POSTGRES_HOST}:${process.env.POSTGRES_PORT}`)
}

bootstrap().catch((error) => {
  console.error('Backend bootstrap failed', error)
  process.exitCode = 1
})
