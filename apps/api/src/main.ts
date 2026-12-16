import 'dotenv/config';
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: true,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: false,
      transform: true,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('API Giám sát Chất lượng Nước sạch Thanh Hóa')
    .setDescription(
      'REST API Hệ thống Giám sát Chất lượng Nước sạch Tỉnh Thanh Hóa — 6 phân hệ giám sát, phân quyền 6 vai trò, QA/QC và tích hợp IoT/Lab',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  // Single-container mode (Render.com / Koyeb / Railway): serve built React SPA alongside /api
  if (process.env.SERVE_STATIC_WEB === 'true') {
    const candidates = [
      path.resolve(process.cwd(), 'apps/web/dist'),
      path.resolve(__dirname, '../../../web/dist'),
      path.resolve(__dirname, '../../web/dist'),
    ];
    const webDist = candidates.find((p) => fs.existsSync(path.join(p, 'index.html')));
    if (webDist) {
      app.useStaticAssets(webDist);
      app.use((req: any, res: any, next: any) => {
        if (req.method === 'GET' && !req.path.startsWith('/api')) {
          return res.sendFile(path.join(webDist, 'index.html'));
        }
        return next();
      });
      console.log(`Serving static React SPA from ${webDist}`);
    } else {
      console.warn('SERVE_STATIC_WEB=true but apps/web/dist/index.html was not found.');
    }
  }

  const port = Number(process.env.PORT || process.env.API_PORT || 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`API running on http://localhost:${port}/api (Swagger: http://localhost:${port}/api/docs)`);
}

bootstrap();
