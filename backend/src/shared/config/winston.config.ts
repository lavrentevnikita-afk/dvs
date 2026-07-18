import { WinstonModule, utilities as nestWinstonModuleUtilities } from 'nest-winston'
import * as winston from 'winston'
import { join } from 'path'

const logDir = join(process.cwd(), 'logs')
const transports: winston.transport[] = [
  new winston.transports.Console({
    level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.ms(),
      nestWinstonModuleUtilities.format.nestLike('SouvenirShop', {
        colors: process.env.NODE_ENV !== 'production',
        prettyPrint: process.env.NODE_ENV !== 'production',
      }),
    ),
  }),
]

if ((process.env.LOG_TO_FILES || '').toLowerCase() === 'true') {
  transports.push(
    new winston.transports.File({
      level: 'error',
      filename: join(logDir, 'error.log'),
      format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
      maxsize: 5242880,
      maxFiles: 5,
    }),
    new winston.transports.File({
      level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
      filename: join(logDir, 'combined.log'),
      format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
      maxsize: 5242880,
      maxFiles: 10,
    }),
  )
}

export const winstonConfig = WinstonModule.createLogger({
  transports,
})
