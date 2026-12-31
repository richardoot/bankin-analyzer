<script setup lang="ts">
  /**
   * Publique et sans authentification, à dessein : Enable Banking exige une
   * « Terms URL » pour toute application en environnement Production — le
   * tutoriel de la carte Enable Banking pointe ici.
   */

  import LegalSection from '@/components/LegalSection.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  import PageShell from '@/components/ui/PageShell.vue'
</script>

<template>
  <PageShell width="narrow">
    <PageHeader
      title="Conditions d’utilisation"
      subtitle="Ce que fait Finance Analyzer, ce qu’il ne fait pas, et ce qui dépend de vous."
    />

    <LegalSection title="Le service">
      <p>
        Finance Analyzer permet d’importer, de catégoriser et d’analyser ses
        finances personnelles. La synchronisation bancaire se fait au nom de
        votre propre application Enable Banking, que vous créez et déclarez
        vous-même&nbsp;; l’accès aux comptes repose sur le consentement que vous
        donnez à votre banque (DSP2), en lecture seule, et reste révocable à
        tout moment auprès d’elle.
      </p>
    </LegalSection>

    <LegalSection title="Ce que le service n’est pas">
      <p>
        Finance Analyzer ne fournit aucun conseil financier et n’initie aucun
        paiement ni aucun ordre sur vos comptes. Les analyses présentées sont
        informatives et calculées à partir des données que vous fournissez.
      </p>
      <p>
        Une partie du classement des opérations et le résumé du mois sont
        produits par une intelligence artificielle, qui peut se tromper. Chaque
        classement reste modifiable.
      </p>
    </LegalSection>

    <LegalSection title="Vos responsabilités">
      <p>
        Vous restez responsable de vos identifiants de connexion et de votre
        application Enable Banking (App ID et clé privée). La clé privée n’est
        téléchargeable qu’une fois depuis le Control Panel d’Enable
        Banking&nbsp;: conservez-en une copie en lieu sûr.
      </p>
    </LegalSection>

    <LegalSection title="Disponibilité et résiliation">
      <p>
        Le service est fourni tel quel, sans garantie de disponibilité. Vous
        pouvez supprimer votre compte à tout moment&nbsp;; cette suppression
        efface vos données conformément à la
        <RouterLink to="/privacy">politique de confidentialité</RouterLink>.
      </p>
    </LegalSection>
  </PageShell>
</template>
