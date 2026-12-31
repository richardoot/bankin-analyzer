import {
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
} from '@nestjs/common'
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger'
import { AccountsService } from './accounts.service'
import {
  AccountDeletionResultDto,
  AccountDeletionSummaryDto,
  AccountDto,
  ImportLabelDto,
  ImportLabelsDto,
  UpdateAccountDto,
} from './dto'
import { SupabaseGuard, CurrentUser } from '../auth'
import type { User } from '../generated/prisma'

@ApiTags('accounts')
@ApiBearerAuth()
@UseGuards(SupabaseGuard)
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Get()
  @ApiOperation({ summary: 'Get all accounts for the current user' })
  @ApiResponse({ status: 200, type: [AccountDto] })
  async findAll(@CurrentUser() user: User): Promise<AccountDto[]> {
    const accounts = await this.accountsService.findAllByUser(user.id)
    return accounts.map(account => ({
      id: account.id,
      name: account.name,
      type: account.type,
      divisor: account.divisor,
      isExcludedFromBudget: account.isExcludedFromBudget,
      isExcludedFromStats: account.isExcludedFromStats,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    }))
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a specific account' })
  @ApiResponse({ status: 200, type: AccountDto })
  @ApiResponse({ status: 404, description: 'Account not found' })
  async findOne(
    @CurrentUser() user: User,
    @Param('id') id: string
  ): Promise<AccountDto> {
    const account = await this.accountsService.findOne(user.id, id)
    return {
      id: account.id,
      name: account.name,
      type: account.type,
      divisor: account.divisor,
      isExcludedFromBudget: account.isExcludedFromBudget,
      isExcludedFromStats: account.isExcludedFromStats,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    }
  }

  @Post('import-labels')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Which account each label of an export already stands for',
    description:
      'Nothing is written. A label nobody has seen comes back without an ' +
      'account, so the interface can ask which one it is before importing.',
  })
  @ApiResponse({ status: 200, type: [ImportLabelDto] })
  async importLabels(
    @CurrentUser() user: User,
    @Body() dto: ImportLabelsDto
  ): Promise<ImportLabelDto[]> {
    const known = await this.accountsService.findByImportLabels(
      user.id,
      dto.labels
    )
    return [...known].map(([label, account]) => ({
      label,
      accountId: account?.id ?? null,
      accountName: account?.name ?? null,
    }))
  }

  @Get(':id/deletion-summary')
  @ApiOperation({
    summary: 'Preview what deleting an account would remove',
  })
  @ApiResponse({ status: 200, type: AccountDeletionSummaryDto })
  @ApiResponse({ status: 404, description: 'Account not found' })
  async deletionSummary(
    @CurrentUser() user: User,
    @Param('id') id: string
  ): Promise<AccountDeletionSummaryDto> {
    return this.accountsService.getDeletionSummary(user.id, id)
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update an account' })
  @ApiResponse({ status: 200, type: AccountDto })
  @ApiResponse({ status: 404, description: 'Account not found' })
  async update(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto
  ): Promise<AccountDto> {
    const account = await this.accountsService.update(user.id, id, dto)
    return {
      id: account.id,
      name: account.name,
      type: account.type,
      divisor: account.divisor,
      isExcludedFromBudget: account.isExcludedFromBudget,
      isExcludedFromStats: account.isExcludedFromStats,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    }
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Delete an account and the transactions booked on it',
  })
  @ApiResponse({ status: 200, type: AccountDeletionResultDto })
  @ApiResponse({ status: 404, description: 'Account not found' })
  async remove(
    @CurrentUser() user: User,
    @Param('id') id: string
  ): Promise<AccountDeletionResultDto> {
    return this.accountsService.remove(user.id, id)
  }
}
