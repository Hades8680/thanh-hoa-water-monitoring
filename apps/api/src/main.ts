import 'dotenv/config';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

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

  const port = Number(process.env.API_PORT || 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`API running on http://localhost:${port}/api (Swagger: http://localhost:${port}/api/docs)`);
}

bootstrap();
