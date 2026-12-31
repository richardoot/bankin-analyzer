<script setup lang="ts">
  /**
   * Every user brings their own Enable Banking application — its App ID and
   * the `.pem` private key downloaded once from the Control Panel. There is
   * no server-wide default to fall back to: without this, `GET
   * /bank-sync/status` answers `configured: false` and nothing bank-related
   * is offered.
   */
  import { onMounted, ref } from 'vue'
  import { api } from '@/lib/api'
  import { useToast } from '@/composables/useToast'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import CopyableValue from '@/components/settings/CopyableValue.vue'
  import { bankSyncError } from '@/lib/bankSyncMessages'

  const emit = defineEmits<{ changed: [] }>()

  const applicationId = ref<string | null>(null)
  const loading = ref(true)
  const applicationIdInput = ref('')
  const file = ref<File | null>(null)
  const saving = ref(false)
  const removing = ref(false)
  /** The private key is never given back: removing it is asked first. */
  const confirmingRemove = ref(false)
  /** What the save was refused for: beside the form, until the next try. */
  const saveError = ref<string | null>(null)
  /** Open while there is something to create, a reminder once it is done. */
  const tutorialOpen = ref(true)

  const toast = useToast()

  const redirectUrl = `${window.location.origin}/bank-callback`
  // Exigées par Enable Banking pour une application en environnement
  // Production — les pages publiques de cette application, à copier telles
  // quelles dans le formulaire de création.
  const privacyUrl = `${window.location.origin}/privacy`
  const termsUrl = `${window.location.origin}/terms`

  async function load(): Promise<void> {
    loading.value = true
    try {
      const status = await api.getEnableBankingCredential()
      applicationId.value = status.applicationId
      tutorialOpen.value = status.applicationId === null
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Impossible de lire votre application Enable Banking'
      )
    } finally {
      loading.value = false
    }
  }

  onMounted(load)

  function onFileChange(event: Event): void {
    const input = event.target as HTMLInputElement
    file.value = input.files?.[0] ?? null
  }

  async function save(): Promise<void> {
    if (!applicationIdInput.value || !file.value) return
    saving.value = true
    saveError.value = null
    try {
      const result = await api.saveEnableBankingCredential(
        applicationIdInput.value.trim(),
        file.value
      )
      applicationId.value = result.applicationId
      applicationIdInput.value = ''
      file.value = null
      tutorialOpen.value = false
      toast.success('Application Enable Banking enregistrée')
      if (result.active === false) {
        // Enregistrée mais pas encore active : Enable Banking refusera tout
        // appel bancaire tant qu'elle n'est pas activée depuis le Control
        // Panel — dit ici, pendant que l'utilisateur y est encore.
        toast.info(
          "Votre application n'est pas encore active chez Enable Banking : " +
            'activez-la depuis le Control Panel (« Activate by linking ' +
            'accounts »), sinon la liste des banques restera indisponible.'
        )
      }
      emit('changed')
    } catch (err) {
      saveError.value = bankSyncError(err, 'Enregistrement impossible')
    } finally {
      saving.value = false
    }
  }

  async function remove(): Promise<void> {
    removing.value = true
    try {
      await api.removeEnableBankingCredential()
      applicationId.value = null
      tutorialOpen.value = true
      confirmingRemove.value = false
      toast.success('Application Enable Banking supprimée')
      emit('changed')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Suppression impossible')
    } finally {
      removing.value = false
    }
  }
</script>

<template>
  <div
    class="rounded-xl border border-gray-200 p-4 sm:p-5 dark:border-slate-700"
    data-testid="enable-banking-credential-card"
  >
    <h3 class="text-lg font-semibold text-gray-900 dark:text-gray-100">
      Votre application Enable Banking
    </h3>
    <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
      {{
        applicationId
          ? "C'est en son nom que vos banques sont lues."
          : 'Suivez les étapes chez Enable Banking, puis rapportez ici un identifiant et un fichier : les deux champs vous attendent en bas.'
      }}
    </p>

    <p v-if="loading" class="mt-4 text-sm text-gray-500 dark:text-gray-400">
      Chargement…
    </p>

    <template v-else>
      <div
        v-if="applicationId"
        class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary-50 p-4 dark:bg-primary-900/20"
        data-testid="enable-banking-credential-configured"
      >
        <p class="min-w-0 text-sm text-primary-800 dark:text-primary-200">
          Configurée — identifiant d'application :
          <code class="font-mono break-all">{{ applicationId }}</code>
        </p>
        <BaseButton
          variant="danger-outline"
          size="sm"
          data-testid="remove-credential-button"
          :disabled="removing"
          @click="confirmingRemove = true"
        >
          Supprimer
        </BaseButton>
      </div>

      <details
        class="mt-4 rounded-lg bg-gray-50 p-4 text-sm dark:bg-slate-800"
        data-testid="enable-banking-tutorial"
        :open="tutorialOpen"
        @toggle="tutorialOpen = ($event.target as HTMLDetailsElement).open"
      >
        <summary
          class="cursor-pointer font-medium text-gray-700 dark:text-gray-300"
        >
          Comment créer une application Enable Banking ?
        </summary>
        <ol
          class="mt-3 list-decimal space-y-2 pl-5 text-gray-600 dark:text-gray-400"
        >
          <li>
            Rendez-vous sur
            <a
              href="https://enablebanking.com/sign-in/"
              target="_blank"
              rel="noopener noreferrer"
              class="text-primary-700 underline hover:text-primary-800 dark:text-primary-400 dark:hover:text-primary-300"
              >enablebanking.com/sign-in</a
            >
            — un compte est créé automatiquement à la première connexion.
          </li>
          <li>
            Dans leur espace de gestion (« Control Panel »), ouvrez l'onglet
            <strong>« API applications »</strong> et créez une application.
          </li>
          <li>
            Choisissez l'environnement <strong>« Production »</strong> — le bac
            à sable (Sandbox) ne donne accès qu'à des banques de test.
          </li>
          <li>
            Pour la génération de la clé privée RSA, cochez
            <strong
              >« Generate in the browser (using SubtleCrypto) and export private
              key »</strong
            >
            : le fichier <code>.pem</code> est téléchargé à la création.
            <strong
              >Ce téléchargement est unique : le Control Panel ne la redonnera
              plus jamais ensuite</strong
            >, gardez-en une copie en lieu sûr.
          </li>
          <li>
            Indiquez cette URL de redirection — c'est celle par laquelle votre
            banque vous renverra ici une fois l'autorisation donnée :
            <CopyableValue :value="redirectUrl" label="l'URL de redirection" />
          </li>
          <li>
            Le mode Production demande aussi une «&nbsp;Privacy URL&nbsp;» et
            une «&nbsp;Terms URL&nbsp;» : indiquez les pages publiques de cette
            application, telles quelles :
            <CopyableValue
              :value="privacyUrl"
              label="la Privacy URL"
              data-testid="privacy-url"
            />
            <CopyableValue
              :value="termsUrl"
              label="la Terms URL"
              data-testid="terms-url"
            />
          </li>
          <li>
            Une fois l'application créée, notez son
            <strong>identifiant (App ID)</strong> — il est affiché en clair dans
            le Control Panel, vous pourrez toujours le retrouver.
          </li>
          <li>
            Toujours dans le Control Panel,
            <strong
              >activez l'application en y connectant directement vos
              banques</strong
            >
            («&nbsp;Activate by linking accounts&nbsp;») : autorisez-y au moins
            un de vos comptes. Tant que cette étape n'est pas faite,
            l'application reste inactive et Enable Banking refuse de servir la
            liste des banques ici.
          </li>
          <li>
            Renseignez les deux champs ci-dessous et cliquez sur « Enregistrer
            ». La clé est vérifiée avant d'être conservée : si elle est refusée,
            revérifiez le fichier téléchargé.
          </li>
        </ol>
      </details>

      <div v-if="!applicationId" class="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <BaseField
            v-model="applicationIdInput"
            label="Identifiant d'application (App ID)"
            size="sm"
            type="text"
            data-testid="application-id-input"
            placeholder="ex. 3fae2b1c-…"
          />
        </div>
        <div>
          <label
            for="eb-key-file"
            class="text-sm font-medium text-gray-700 dark:text-gray-300"
          >
            Clé privée (fichier .pem)
          </label>
          <input
            id="eb-key-file"
            type="file"
            accept=".pem"
            data-testid="private-key-file-input"
            class="mt-1 w-full text-sm text-gray-700 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium dark:text-gray-300 dark:file:bg-slate-800"
            @change="onFileChange"
          />
        </div>
        <InlineAlert
          v-if="saveError"
          class="sm:col-span-2"
          title="Application non enregistrée"
          data-testid="credential-save-error"
        >
          {{ saveError }}
        </InlineAlert>
        <div class="sm:col-span-2">
          <BaseButton
            data-testid="save-credential-button"
            :disabled="!applicationIdInput || !file"
            :loading="saving"
            @click="save"
          >
            {{ saving ? 'Enregistrement…' : 'Enregistrer' }}
          </BaseButton>
        </div>
      </div>
    </template>

    <ConfirmDialog
      :open="confirmingRemove"
      title="Supprimer votre application Enable Banking ?"
      :loading="removing"
      @confirm="remove"
      @cancel="confirmingRemove = false"
    >
      La synchronisation bancaire s'arrêtera. La clé privée n'est jamais
      redonnée : pour reconnecter une banque, il faudra en télécharger une
      nouvelle depuis le Control Panel d'Enable Banking et l'enregistrer ici.
    </ConfirmDialog>
  </div>
</template>
