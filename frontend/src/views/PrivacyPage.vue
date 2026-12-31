<script setup lang="ts">
  /**
   * Publique et sans authentification, à dessein : Enable Banking exige une
   * « Privacy URL » pour toute application en environnement Production, et
   * la page doit être lisible par leurs équipes comme par l'utilisateur qui
   * la déclare — le tutoriel de la carte Enable Banking pointe ici.
   *
   * Chaque phrase décrit ce que fait le code. Changer l'un oblige à relire
   * l'autre : les champs envoyés à l'IA (backend/src/ai-suggestions,
   * trends/trend.digest.ts), Sentry (common/sentry.ts, lib/sentry.ts), les
   * outils ouverts aux applications (backend/src/mcp), ce que garde le
   * navigateur (localStorage) et ce qu'efface la suppression du compte
   * (users.service.ts et les cascades de schema.prisma).
   */

  import LegalSection from '@/components/LegalSection.vue'
  import PageHeader from '@/components/ui/PageHeader.vue'
  import PageShell from '@/components/ui/PageShell.vue'
</script>

<template>
  <PageShell width="narrow">
    <PageHeader
      title="Politique de confidentialité"
      subtitle="Ce que Finance Analyzer enregistre, à qui il le transmet, et comment l’effacer."
    />

    <LegalSection title="En bref">
      <ul data-testid="privacy-summary">
        <li>Vos données ne sont ni vendues, ni utilisées pour la publicité.</li>
        <li>
          Une intelligence artificielle, Claude d’Anthropic, lit le libellé et
          le montant de certaines opérations pour les classer, et vos totaux du
          mois si vous en ouvrez le résumé.
        </li>
        <li>
          Vos données restent tant que vous ne les supprimez pas. Supprimer
          votre compte les efface de la base.
        </li>
      </ul>
    </LegalSection>

    <LegalSection title="Quelles données sont enregistrées">
      <ul>
        <li>
          <strong>Votre compte</strong>&nbsp;: votre adresse e-mail et ce qui
          permet de vous connecter.
        </li>
        <li>
          <strong>Vos finances</strong>&nbsp;: vos comptes et vos opérations
          (date, libellé, montant), importés depuis un fichier ou synchronisés
          depuis votre banque. Un fichier importé est lu dans votre
          navigateur&nbsp;: seuls ses opérations et son nom sont enregistrés.
        </li>
        <li>
          <strong>Ce que vous ajoutez</strong>&nbsp;: catégories, notes,
          étiquettes, budgets, et le nom des personnes à qui vous demandez un
          remboursement.
        </li>
        <li>
          <strong>Si vous connectez une banque</strong>&nbsp;: l’IBAN et le
          solde de vos comptes, et chaque opération telle que la banque l’a
          transmise, y compris le nom de l’émetteur ou du bénéficiaire quand
          elle le donne.
        </li>
      </ul>
      <p>
        L’accès à votre banque est en lecture seule, avec le consentement que
        vous lui donnez. Une fois la connexion faite, la synchronisation se
        lance aussi chaque nuit.
      </p>
    </LegalSection>

    <LegalSection title="À quoi elles servent">
      <p>
        À vous présenter l’analyse de vos propres finances. Vos données ne sont
        ni vendues, ni utilisées à des fins publicitaires.
      </p>
      <p>
        Une seule chose est mise en commun entre utilisateurs&nbsp;: les
        catégories choisies pour un même marchand. Si au moins deux personnes
        ont classé un marchand de la même façon, cette catégorie peut être
        appliquée aux opérations des autres. Personne ne voit pour autant vos
        libellés, vos montants ni votre identité.
      </p>
    </LegalSection>

    <LegalSection title="Qui les reçoit">
      <p>
        L’application s’appuie sur des services extérieurs. Chacun reçoit ce
        qu’il lui faut pour son rôle&nbsp;:
      </p>
      <dl class="space-y-3" data-testid="privacy-recipients">
        <div>
          <dt>Supabase</dt>
          <dd>
            Héberge la base de données, dans l’Union européenne, et gère votre
            connexion.
          </dd>
        </div>
        <div>
          <dt>Vercel</dt>
          <dd>
            Héberge le site et fait tourner le serveur, à Dublin. Ses journaux
            techniques notent chaque requête (adresse appelée, durée, résultat)
            avec un identifiant interne, sans son contenu.
          </dd>
        </div>
        <div>
          <dt>Anthropic</dt>
          <dd>
            Fournit l’intelligence artificielle, Claude, qui classe des
            opérations et rédige le résumé du mois. Le détail est donné
            ci-dessous.
          </dd>
        </div>
        <div>
          <dt>Enable Banking</dt>
          <dd>
            Fait le lien avec votre banque, si vous en connectez une&nbsp;: les
            données qu’elle transmet passent par lui. Il reçoit aussi un
            identifiant interne et, quand vous connectez une banque ou lancez
            vous-même une synchronisation, votre adresse IP et le type de votre
            navigateur. Les logos des banques sont aussi chargés depuis
            l’adresse qu’il fournit.
          </dd>
        </div>
        <div>
          <dt>Sentry</dt>
          <dd>
            Reçoit les erreurs et les temps de réponse de l’application, avec un
            identifiant interne, et le nom de la banque quand une
            synchronisation de nuit échoue. L’application est réglée pour ne pas
            y joindre le contenu des requêtes, les recherches ni votre adresse
            e-mail.
          </dd>
        </div>
        <div>
          <dt>Google</dt>
          <dd>
            Confirme votre identité, seulement si vous choisissez de vous
            connecter avec Google.
          </dd>
        </div>
      </dl>
    </LegalSection>

    <LegalSection title="Ce que lit l’intelligence artificielle">
      <ul data-testid="privacy-ai">
        <li>
          <strong>Pour classer une opération</strong>&nbsp;: son libellé, son
          montant, si c’est une dépense ou un revenu, la liste de vos catégories
          et, après une synchronisation, jusqu’à deux libellés proches que vous
          avez déjà classés. C’est automatique après une synchronisation, pour
          les opérations que l’application ne sait pas classer seule. À l’import
          d’un fichier, cela n’a lieu que si vous avez désactivé « Utiliser les
          catégories du fichier » dans les réglages.
        </li>
        <li>
          <strong>Pour choisir une icône</strong>&nbsp;: le nom des catégories
          et sous-catégories qui n’en ont pas.
        </li>
        <li>
          <strong>Pour rédiger le résumé du mois</strong>, quand vous
          l’ouvrez&nbsp;: vos totaux du mois (dépenses, revenus, épargne) et les
          changements relevés, avec leurs montants et le nom des catégories,
          abonnements ou marchands concernés.
        </li>
      </ul>
      <p>
        L’application n’y joint ni votre adresse e-mail, ni vos IBAN, ni le nom
        de vos comptes, ni vos notes. Mais un libellé est écrit par la
        banque&nbsp;: celui d’un virement peut contenir le nom d’une personne.
      </p>
    </LegalSection>

    <LegalSection title="Les applications que vous connectez">
      <p>
        Vous pouvez autoriser une application extérieure, comme un assistant IA,
        à accéder à votre compte. Elle peut alors
        <strong>lire</strong> vos opérations, catégories, budgets, récurrences,
        étiquettes, personnes et remboursements, et <strong>modifier</strong> le
        classement, les étiquettes et l’étalement de vos opérations sur
        plusieurs mois, ou créer et régler des remboursements.
      </p>
      <p>
        Cet accord porte sur tout votre compte&nbsp;: rien ne le limite
        techniquement à ces actions, et l’application pourrait aussi supprimer
        des données. Aucun écran ne permet encore de le retirer. Ce qu’elle fait
        des données lues dépend de ses propres règles.
      </p>
    </LegalSection>

    <LegalSection title="Ce qui reste dans votre navigateur">
      <p>
        L’application n’utilise pas de cookies. Elle garde dans le stockage
        local de votre navigateur votre session de connexion, le thème, vos
        derniers filtres (recherche comprise) et les dernières catégories
        utilisées. La déconnexion efface la session&nbsp;; supprimer votre
        compte efface aussi le reste, sauf le thème. Sinon, il demeure jusqu’à
        ce que vous vidiez les données du site.
      </p>
    </LegalSection>

    <LegalSection title="Conservation et suppression">
      <p>
        Vos données sont gardées tant que vous ne les supprimez pas&nbsp;: aucun
        effacement automatique n’est prévu. Supprimer des opérations ou annuler
        une synchronisation n’efface pas la copie de ce que la banque a
        transmis&nbsp;; elle disparaît avec votre compte.
      </p>
      <p>
        Supprimer votre compte, depuis la page « Mon profil », efface de la base
        toutes vos données et votre identité de connexion. Cela n’efface pas ce
        que les services cités plus haut ont déjà reçu, et ne retire pas
        l’autorisation donnée à votre banque&nbsp;: elle se révoque auprès
        d’elle.
      </p>
      <p>
        La clé privée de votre application Enable Banking est enregistrée
        chiffrée (AES-256-GCM) et n’est jamais réaffichée. Son identifiant (App
        ID) est enregistré en clair.
      </p>
    </LegalSection>

    <LegalSection title="Vos droits">
      <p>
        Vous pouvez consulter vos données et les supprimer à tout moment depuis
        l’application. Elle ne propose pas encore de les exporter.
      </p>
    </LegalSection>
  </PageShell>
</template>
