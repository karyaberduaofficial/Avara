import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { getEnv } from '../../config/env';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const env = getEnv();
        return {
          secret: env.JWT_ACCESS_SECRET,
          signOptions: { expiresIn: env.JWT_ACCESS_TTL_SECONDS },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, ResourceScopeService],
  exports: [AuthService, JwtModule, ResourceScopeService],
})
export class AuthModule {}
