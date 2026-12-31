import { Module } from '@nestjs/common'
import { PrismaModule } from '../prisma/prisma.module'
import { AccountsModule } from '../accounts/accounts.module'
import { AuthModule } from '../auth/auth.module'
import { AiSuggestionsModule } from '../ai-suggestions/ai-suggestions.module'
import { RecurrencesModule } from '../recurrences/recurrences.module'
import { BankSyncController } from './bank-sync.controller'
import { BankSyncScheduleController } from './bank-sync-schedule.controller'
import { BankSyncService } from './bank-sync.service'
import { EnableBankingClient } from './enable-banking.client'
import { EnableBankingCredentialsService } from './enable-banking-credentials.service'

@Module({
  imports: [
    PrismaModule,
    AccountsModule,
    AuthModule,
    AiSuggestionsModule,
    RecurrencesModule,
  ],
  controllers: [BankSyncController, BankSyncScheduleController],
  providers: [
    BankSyncService,
    EnableBankingClient,
    EnableBankingCredentialsService,
  ],
  exports: [BankSyncService],
})
export class BankSyncModule {}
