import { Router } from 'express';
import { prisma } from '../prisma';
import { authMiddleware, requireRole } from '../middleware/auth';
import { realtimeService } from '../services/realtimeService';
import { 
  sendNewTransactionNotification, 
  sendTransactionCompletedNotification, 
  sendTransactionCancelledNotification 
} from '../services/emailService';

const router = Router();

// 1. Liste des transactions (Authentifié)
router.get('/', authMiddleware, async (req, res) => {
  try {
    const { status, operator, search, limit, page } = req.query;

    const where: any = {};
    if (status && status !== 'all') {
      where.status = String(status);
    }
    if (operator && operator !== 'all') {
      where.operator = String(operator);
    }
    if (search) {
      const q = String(search).trim();
      const qDigits = q.replace(/\D/g, '');
      const searchConditions: any[] = [
        { referenceNumber: { contains: q } },
        { senderName: { contains: q } },
        { receiverName: { contains: q } },
        { senderPhone: { contains: q } },
        { receiverPhone: { contains: q } },
      ];
      if (qDigits && qDigits.length >= 3) {
        searchConditions.push(
          { senderPhone: { contains: qDigits } },
          { receiverPhone: { contains: qDigits } }
        );
      }
      where.OR = searchConditions;
    }

    // Pagination optionnelle : par défaut retourne toutes les transactions sans troncature à 250
    const hasExplicitPagination = Boolean(limit && String(limit).toLowerCase() !== 'all') || Boolean(page);
    const take = hasExplicitPagination ? Math.min(Math.max(1, parseInt(String(limit || '250'), 10) || 250), 10000) : undefined;
    const pageNum = hasExplicitPagination ? Math.max(1, parseInt(String(page || '1'), 10) || 1) : 1;
    const skip = hasExplicitPagination && take ? (pageNum - 1) * take : undefined;

    // Requêtes légères en parallèle : évite de transférer les blobs base64 (@db.LongText) depuis MySQL sur la liste
    const [totalCount, transactions, dataProofRows, externalProofRows] = await Promise.all([
      prisma.transaction.count({ where }),
      prisma.transaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...(hasExplicitPagination ? { skip, take } : {}),
        select: {
          id: true,
          referenceNumber: true,
          senderName: true,
          senderPhone: true,
          receiverName: true,
          receiverPhone: true,
          operator: true,
          serviceType: true,
          channel: true,
          amountDOP: true,
          amountHTG: true,
          amountUSD: true,
          exchangeRate: true,
          feeDOP: true,
          commissionDOP: true,
          createdByNode: true,
          createdByName: true,
          createdByRole: true,
          isAdminNominalTrace: true,
          assignedToNode: true,
          assignedToRole: true,
          assignedToName: true,
          proofNotes: true,
          status: true,
          createdAt: true,
          completedAt: true,
          cancelledAt: true,
          cancellationReason: true,
        },
      }),
      prisma.transaction.findMany({
        where: { AND: [where, { proofUrl: { startsWith: 'data:' } }] },
        select: { id: true },
      }),
      prisma.transaction.findMany({
        where: {
          AND: [
            where,
            { proofUrl: { not: null } },
            { proofUrl: { not: '' } },
            { NOT: { proofUrl: { startsWith: 'data:' } } },
          ],
        },
        select: { id: true, proofUrl: true },
      }),
    ]);

    const dataProofIds = new Set(dataProofRows.map((r) => r.id));
    const externalProofMap = new Map(externalProofRows.map((r) => [r.id, r.proofUrl]));

    // Normalisation optimisée des preuves photo : on sert via l'endpoint dédié /api/transactions/:id/proof
    // pour éviter d'alourdir les payloads JSON et préserver les quotas navigateurs
    const lightweightTxs = transactions.map((t) => ({
      ...t,
      proofUrl: dataProofIds.has(t.id)
        ? `/api/transactions/${t.id}/proof`
        : (externalProofMap.get(t.id) ?? null),
    }));

    // En-têtes de pagination standard pour les applications et intégrations
    res.setHeader('X-Total-Count', String(totalCount));
    res.setHeader('X-Total-Pages', String(hasExplicitPagination && take ? Math.ceil(totalCount / take) : 1));
    res.setHeader('X-Current-Page', String(pageNum));

    return res.json(lightweightTxs);
  } catch (error) {
    console.error('Erreur get transactions:', error);
    return res.status(500).json({ error: 'Erreur lors de la récupération des transactions.' });
  }
});

// 1.1 Récupération sécurisée et optimisée de l'image de preuve (Accessible pour rendu direct <img>)
router.get('/:id/proof', async (req, res) => {
  try {
    const { id } = req.params;
    const tx = await prisma.transaction.findUnique({
      where: { id },
      select: { proofUrl: true, referenceNumber: true },
    });

    if (!tx || !tx.proofUrl) {
      return res.status(404).send('Preuve introuvable pour cette transaction.');
    }

    if (tx.proofUrl.startsWith('data:')) {
      const commaIndex = tx.proofUrl.indexOf(',');
      if (commaIndex > -1) {
        const meta = tx.proofUrl.substring(0, commaIndex);
        const base64Data = tx.proofUrl.substring(commaIndex + 1);
        const contentType = meta.replace('data:', '').replace(';base64', '') || 'image/jpeg';
        const imgBuffer = Buffer.from(base64Data, 'base64');

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Length', imgBuffer.length);
        res.setHeader('Cache-Control', 'public, max-age=604800, immutable'); // Cache 7 jours
        return res.end(imgBuffer);
      }
    }

    // Si c'est déjà une URL externe (ex. S3 / Cloud / CDN)
    if (tx.proofUrl.startsWith('http://') || tx.proofUrl.startsWith('https://')) {
      return res.redirect(tx.proofUrl);
    }

    return res.status(404).send('Preuve introuvable.');
  } catch (error) {
    console.error('Erreur get proof image:', error);
    return res.status(500).send('Erreur lors du chargement de la preuve.');
  }
});

import { z } from 'zod';

const createTransactionSchema = z.object({
  senderName: z.string().min(1, 'Nom de l\'expéditeur requis'),
  senderPhone: z.string().optional().default(''),
  receiverName: z.string().min(1, 'Nom du destinataire requis'),
  receiverPhone: z.string().min(1, 'Téléphone du destinataire requis'),
  operator: z.string().min(1, 'Opérateur requis'),
  serviceType: z.string().optional().default('transfer'),
  amountDOP: z.number().gt(0, 'Le montant en DOP doit être supérieur à 0'),
  amountHTG: z.number().optional().default(0),
  amountUSD: z.number().optional().default(0),
  feeDOP: z.number().optional().default(0),
  commissionDOP: z.number().optional().default(0),
  proofUrl: z.string().optional().nullable(),
  proofNotes: z.string().optional().nullable(),
  currentUserId: z.string().optional(),
});

// 2. Création d'une transaction (Guichet authentifié)
router.post('/', authMiddleware, async (req, res) => {
  try {
    const parseResult = createTransactionSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({ 
        error: parseResult.error.errors.map(e => e.message).join(', ') 
      });
    }

    const {
      senderName,
      senderPhone,
      receiverName,
      receiverPhone,
      operator,
      serviceType,
      amountDOP,
      amountHTG: rawAmountHTG,
      amountUSD,
      feeDOP,
      commissionDOP,
      proofUrl,
      proofNotes,
      currentUserId,
    } = parseResult.data;

    // 2.1 Vérification Kill-Switch
    const ks = await prisma.killSwitch.findUnique({ where: { operator } });
    if (ks && !ks.enabled) {
      return res.status(403).json({
        error: `Le service ${operator.toUpperCase()} est temporairement indisponible (Motif : ${ks.reason || 'Maintenance technique'}). Veuillez réessayer ultérieurement.`
      });
    }

    // 2.2 Récupération du taux officiel et des taux de commission/frais configurés en base
    const [officialRateObj, allDbRates] = await Promise.all([
      prisma.exchangeRate.findUnique({ where: { id: 'rate_official' } }),
      prisma.exchangeRate.findMany(),
    ]);
    const exchangeRate = officialRateObj?.rate || 2.35;

    const dbCommRate = allDbRates.find((r) => r.id === `comm_${operator}`);
    const dbFeeRate = allDbRates.find((r) => r.id === `fee_${operator}`);
    const activeCommPercent = dbCommRate ? dbCommRate.rate : 1.0;
    const activeFeePercent = dbFeeRate ? dbFeeRate.rate : 0.5;

    // 2.3 Récupération de l'agent émetteur authentifié
    const userId = req.user?.id || currentUserId;
    const actor = userId 
      ? await prisma.user.findUnique({ where: { id: userId } })
      : await prisma.user.findFirst({ where: { role: 'admin' } });

    // 2.4 Détermination du canal et routage vers le bon agent
    const isZelle = operator === 'zelle';
    const isHaitiInbound = serviceType === 'haiti_inbound_cash' || senderName === 'Client Haïti';
    const isHaitiCash = operator === 'natcash' || operator === 'natcom';
    const channel = isHaitiCash ? 'haiti_cash' : 'digital_telecom';
    const targetRole = (isZelle || isHaitiInbound) ? 'admin' : (isHaitiCash ? 'agent_haiti' : 'gestionnaire');

    // Calcul Option A (frais et commissions appliqués sur le montant net envoyé; Dépôt = strictement 0)
    const feePct = activeFeePercent > 0 ? activeFeePercent : 0;
    const commPct = activeCommPercent > 0 ? activeCommPercent : 0;
    const totalPct = feePct + commPct;

    let finalFeeDOP = 0;
    let finalCommDOP = 0;
    let netDOP = amountDOP;

    if (!isHaitiInbound && amountDOP > 0 && totalPct > 0) {
      const roundedGross = Math.round(amountDOP);
      if (isZelle) {
        finalFeeDOP = feePct > 0 ? Math.min(roundedGross, Math.round(roundedGross * (feePct / 100))) : 0;
        finalCommDOP = commPct > 0
          ? Math.min(Math.max(0, roundedGross - finalFeeDOP), Math.round(roundedGross * (commPct / 100)))
          : 0;
        netDOP = Math.max(0, roundedGross - finalFeeDOP - finalCommDOP);
      } else {
        const getBaseTier10DOP = (g: number) => {
          if (g <= 0) return 0;
          if (g < 400) return 25;
          if (g >= 2900 && g <= 3399) return 300;
          if (g >= 3900 && g <= 4499) return 400;
          if (g >= 4900 && g <= 5599) return 500;
          if (g >= 5900 && g <= 6699) return 600;
          if (g >= 6700 && g <= 6799) return 650;
          if (g >= 6800 && g <= 6899) return 675;
          if (g >= 6900 && g <= 7799) return 700;
          if (g >= 7800 && g <= 7899) return 775;
          if (g >= 7900 && g <= 8899) return 800;
          if (g >= 8900 && g <= 9999) return 900;
          if (g >= 10000 && g <= 11099) return 1000;
          if (g >= 14900 && g <= 16599) return 1500;
          if (g >= 16600 && g <= 16699) return 1600;
          if (g >= 19900 && g <= 22099) return 2000;
          if (g >= 22100 && g <= 22199) return 2100;
          for (let k = 3; k <= 10; k++) {
            const flatStart = k === 10 ? 100000 : k * 10000 - 100;
            const flatEnd = k * 11000 + 99;
            const bridgeEnd = k * 11100 + 99;
            if (g >= flatStart && g <= flatEnd) return k * 1000;
            if (g > flatEnd && g <= bridgeEnd) {
              return k * 1000 + (Math.floor((g - flatEnd - 1) / 100) + 1) * 100;
            }
          }
          const shifted = g - 400;
          const blockIndex = Math.floor(shifted / 500);
          const rem = shifted % 500;
          return (blockIndex + 1) * 50 + (rem >= 400 ? 25 : 0);
        };

        const base10 = getBaseTier10DOP(roundedGross);
        const maxTotalDeduct = roundedGross < 50 ? Math.floor(roundedGross * 0.5) : roundedGross;
        const rawFee = feePct > 0 ? Math.round(base10 * (feePct / 10)) : 0;
        const rawComm = commPct > 0 ? Math.round(base10 * (commPct / 10)) : 0;

        finalFeeDOP = feePct > 0 ? Math.min(maxTotalDeduct, rawFee) : 0;
        finalCommDOP = commPct > 0
          ? Math.min(Math.max(0, maxTotalDeduct - finalFeeDOP), rawComm)
          : 0;
        netDOP = Math.max(0, roundedGross - finalFeeDOP - finalCommDOP);
      }
    }

    const amountHTG = isHaitiInbound
      ? (rawAmountHTG && rawAmountHTG > 0 ? Math.round(rawAmountHTG) : Math.round(amountDOP * exchangeRate))
      : Math.round(netDOP * exchangeRate);

    let assignedAgent = await prisma.user.findFirst({
      where: { role: targetRole }
    });
    if (!assignedAgent) {
      assignedAgent = actor;
    }

    // 2.5 Génération du numéro de référence unique anti-collision (Date AAMMJJ + 6 chiffres)
    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randomSuffix = Math.floor(100000 + Math.random() * 900000);
    const referenceNumber = isZelle
      ? `#ZEL-${dateStr}-${randomSuffix}`
      : isHaitiInbound
      ? `#INB-${dateStr}-${randomSuffix}`
      : `#TX-${dateStr}-${randomSuffix}`;

    // 2.6 Transaction Atomique prisma.$transaction
    const result = await prisma.$transaction(async (tx) => {
      // 1. Création de la transaction
      const newTx = await tx.transaction.create({
        data: {
          referenceNumber,
          senderName,
          senderPhone: senderPhone || '',
          receiverName,
          receiverPhone,
          operator,
          serviceType: isHaitiInbound ? 'haiti_inbound_cash' : (serviceType || 'transfer'),
          channel,
          amountDOP,
          amountHTG,
          amountUSD: amountUSD || 0,
          exchangeRate,
          feeDOP: finalFeeDOP,
          commissionDOP: finalCommDOP,
          proofUrl: proofUrl || null,
          proofNotes: proofNotes || (isZelle ? `Preuve Zelle ($${amountUSD || 0} USD) soumise pour validation bancaire Admin.` : isHaitiInbound ? `Preuve réception ${operator.toUpperCase()} (${amountHTG.toLocaleString()} HTG) soumise pour validation Admin.` : null),
          createdByNode: actor?.nodeId || 'node-agent-rd-01',
          createdByName: actor?.name || 'Agent Guichet',
          createdByRole: actor?.role || 'agent_rd',
          isAdminNominalTrace: actor?.role === 'admin',
          assignedToNode: assignedAgent?.nodeId || ((isZelle || isHaitiInbound) ? 'node-admin-01' : (isHaitiCash ? 'node-agent-haiti-01' : 'node-gestionnaire-01')),
          assignedToRole: targetRole,
          assignedToName: assignedAgent?.name || ((isZelle || isHaitiInbound) ? 'Administrateur' : (isHaitiCash ? 'Agent Haïti' : 'Gestionnaire')),
          status: 'in_progress',
          completedAt: null,
        },
      });

      // 2. Débit atomique de la balance du compte correspondant (Flottes unifiées : Natcom -> Natcash, Digicel -> MonCash)
      if (!isZelle && !isHaitiInbound) {
        const targetOperator = (operator === 'natcom') ? 'natcash' : (operator === 'digicel') ? 'moncash' : operator;
        const targetBalance = await tx.accountBalance.findFirst({ where: { operator: targetOperator } });
        if (targetBalance) {
          const deduction = targetBalance.currency === 'HTG' ? amountHTG : amountDOP;
          await tx.accountBalance.update({
            where: { id: targetBalance.id },
            data: {
              balance: { decrement: deduction },
              lastUpdated: new Date()
            }
          });
        }
      }

      // 3. Tracé d'audit
      await tx.auditLog.create({
        data: {
          nodeId: actor?.nodeId || 'node-01',
          actorName: actor?.name || 'Guichetier',
          actorRole: actor?.role || 'agent_rd',
          action: 'CREATION_TRANSACTION',
          targetType: 'transaction',
          details: `Saisie transaction ${operator.toUpperCase()} (${referenceNumber}) de ${amountDOP.toLocaleString()} Pesos (${amountHTG.toLocaleString()} HTG) par ${actor?.name}.`,
          nodeStatus: 'SYNCED',
          priority: 'Medium',
        }
      });

      return newTx;
    });

    // Diffusion en temps réel pur (0 délai) à tous les agents connectés
    const lightweightNewTx = {
      ...result,
      proofUrl: result.proofUrl
        ? result.proofUrl.startsWith('data:')
          ? `/api/transactions/${result.id}/proof`
          : result.proofUrl
        : null,
    };
    realtimeService.broadcast('TRANSACTION_CREATED', lightweightNewTx);
    realtimeService.broadcast('BALANCE_UPDATED', { operator });

    // Déclenchement de la notification par e-mail en arrière-plan
    sendNewTransactionNotification(result).catch((e) => console.error('Erreur notification email création tx:', e));

    return res.status(201).json({
      success: true,
      message: `Transaction ${referenceNumber} enregistrée avec succès.`,
      transaction: lightweightNewTx,
    });
  } catch (error) {
    console.error('Erreur create transaction:', error);
    return res.status(500).json({ error: 'Erreur lors de la création de la transaction.' });
  }
});

// 3. Clôture de tâche / Preuve SMS (Agent Haïti, Gestionnaire ou Admin authentifié)
router.patch('/:id/complete', authMiddleware, requireRole('agent_haiti', 'gestionnaire', 'admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { proofNotes, proofUrl } = req.body;

    const existing = await prisma.transaction.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Transaction introuvable.' });
    }

    const preservedProof =
      typeof proofUrl === 'string' && proofUrl.trim().length > 0 && !proofUrl.includes('/transactions/')
        ? proofUrl
        : (existing.proofUrl || null);

    const updated = await prisma.$transaction(async (tx) => {
      const completedTx = await tx.transaction.update({
        where: { id },
        data: {
          status: 'completed',
          completedAt: new Date(),
          proofNotes: proofNotes || 'Validé & Décaissé avec succès',
          proofUrl: preservedProof,
        },
      });

      await tx.auditLog.create({
        data: {
          nodeId: req.user?.nodeId || 'node-agent-haiti-01',
          actorName: req.user?.name || 'Agent Haïti',
          actorRole: req.user?.role || 'agent_haiti',
          action: 'CLOTURE_TACHE',
          targetType: 'transaction',
          details: `Clôture certifiée de la transaction ${existing.referenceNumber}. Preuve : ${proofNotes || 'SMS confirmé'}.`,
          nodeStatus: 'ACK',
          priority: 'Low',
        }
      });

      return completedTx;
    });

    const lightweightTx = {
      ...updated,
      proofUrl: updated.proofUrl
        ? updated.proofUrl.startsWith('data:')
          ? `/api/transactions/${updated.id}/proof`
          : updated.proofUrl
        : null,
    };

    realtimeService.broadcast('TRANSACTION_COMPLETED', lightweightTx);

    // Déclenchement de la notification de clôture par e-mail
    sendTransactionCompletedNotification(updated).catch((e) => console.error('Erreur notification email clôture tx:', e));

    return res.json({ success: true, message: 'Tâche clôturée avec succès.', transaction: lightweightTx });
  } catch (error) {
    return res.status(500).json({ error: 'Erreur lors de la clôture de la tâche.' });
  }
});

// 4. Annulation sécurisée & Remboursement de solde (Admin uniquement)
router.patch('/:id/cancel', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    const existing = await prisma.transaction.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Transaction introuvable.' });
    }

    if (existing.status === 'cancelled') {
      return res.status(400).json({ error: 'Cette transaction est déjà annulée.' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      // 1. Marquer comme annulée
      const cancelledTx = await tx.transaction.update({
        where: { id },
        data: {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancellationReason: reason || 'Annulé par l\'administrateur',
        },
      });

      // 2. Remboursement atomique du solde sur le compte flotte (Flottes unifiées)
      const targetRefundOperator = (existing.operator === 'natcom') ? 'natcash' : (existing.operator === 'digicel') ? 'moncash' : existing.operator;
      const targetBalance = await tx.accountBalance.findFirst({ where: { operator: targetRefundOperator } });
      if (targetBalance) {
        const refundAmount = targetBalance.currency === 'HTG' ? existing.amountHTG : existing.amountDOP;
        await tx.accountBalance.update({
          where: { id: targetBalance.id },
          data: {
            balance: { increment: refundAmount },
            lastUpdated: new Date()
          }
        });
      }

      // 3. Tracé d'audit certifié avec identité JWT
      await tx.auditLog.create({
        data: {
          nodeId: req.user?.nodeId || 'node-admin-01',
          actorName: req.user?.name || 'Alexis D\'Alexis (Admin)',
          actorRole: req.user?.role || 'admin',
          action: 'ANNULATION_TRANSACTION',
          targetType: 'transaction',
          details: `Annulation et restitution du solde pour la transaction ${existing.referenceNumber}. Motif : ${reason || 'Non spécifié'}.`,
          nodeStatus: 'ACK',
          priority: 'High',
        }
      });

      return cancelledTx;
    });

    const targetRefundOperator = (existing.operator === 'natcom') ? 'natcash' : (existing.operator === 'digicel') ? 'moncash' : existing.operator;
    realtimeService.broadcast('TRANSACTION_CANCELLED', updated);
    realtimeService.broadcast('BALANCE_UPDATED', { operator: targetRefundOperator });

    // Déclenchement de la notification d'annulation par e-mail
    sendTransactionCancelledNotification(updated, reason || 'Annulé par l\'administrateur').catch((e) => console.error('Erreur notification email annulation tx:', e));

    return res.json({ success: true, message: 'Transaction annulée et solde restitué.', transaction: updated });
  } catch (error) {
    return res.status(500).json({ error: 'Erreur lors de l\'annulation de la transaction.' });
  }
});

// 5. Modification administrative avec liste blanche de champs (Admin uniquement)
router.patch('/:id', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      senderName, 
      senderPhone, 
      receiverName, 
      receiverPhone, 
      operator, 
      status, 
      notes, 
      proofNotes,
      amountDOP,
      amountHTG,
      amountUSD,
      commissionDOP,
      feeDOP
    } = req.body;

    const existing = await prisma.transaction.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Transaction introuvable.' });
    }

    const allowedUpdates: any = {};
    if (typeof senderName === 'string') allowedUpdates.senderName = senderName.trim();
    if (typeof senderPhone === 'string') allowedUpdates.senderPhone = senderPhone.trim();
    if (typeof receiverName === 'string') allowedUpdates.receiverName = receiverName.trim();
    if (typeof receiverPhone === 'string') allowedUpdates.receiverPhone = receiverPhone.trim();
    if (typeof operator === 'string') allowedUpdates.operator = operator.trim();
    if (typeof status === 'string') allowedUpdates.status = status.trim();
    if (typeof notes === 'string') allowedUpdates.proofNotes = notes.trim();
    if (typeof proofNotes === 'string') allowedUpdates.proofNotes = proofNotes.trim();
    if (typeof amountDOP === 'number' && !isNaN(amountDOP)) {
      allowedUpdates.amountDOP = amountDOP;
      const rate = existing.exchangeRate || 2.35;
      allowedUpdates.amountHTG = Math.round(amountDOP * rate);
    }
    if (typeof amountHTG === 'number' && !isNaN(amountHTG)) {
      allowedUpdates.amountHTG = amountHTG;
    }
    if (typeof amountUSD === 'number' && !isNaN(amountUSD)) {
      allowedUpdates.amountUSD = amountUSD;
    }
    if (typeof commissionDOP === 'number' && !isNaN(commissionDOP) && commissionDOP >= 0) {
      allowedUpdates.commissionDOP = commissionDOP;
    }
    if (typeof feeDOP === 'number' && !isNaN(feeDOP) && feeDOP >= 0) {
      allowedUpdates.feeDOP = feeDOP;
    }

    const updated = await prisma.transaction.update({
      where: { id },
      data: allowedUpdates,
    });

    const actorName = req.user?.name || 'Administrateur';
    await prisma.auditLog.create({
      data: {
        nodeId: req.user?.nodeId || 'admin-node',
        actorName,
        actorRole: 'admin',
        action: 'TRANSACTION_UPDATED',
        targetType: 'transaction',
        details: `Modification administrative de la transaction ${existing.referenceNumber} par ${actorName}.`,
        nodeStatus: 'SYNCED',
        priority: 'Normal',
      },
    }).catch((err) => console.warn('Avertissement audit log modification tx:', err));

    realtimeService.broadcast('TRANSACTION_UPDATED', updated);

    return res.json({ success: true, message: 'Transaction mise à jour avec succès.', transaction: updated });
  } catch (error) {
    console.error('Erreur modification transaction:', error);
    return res.status(500).json({ error: 'Erreur lors de la mise à jour.' });
  }
});

// 6. Nettoyage administratif sécurisé des données de test (Admin uniquement)
router.post('/purge-test-data', authMiddleware, requireRole('admin'), async (req, res) => {
  try {
    const actorName = req.user?.name || "Alexis D'Alexis (Admin)";
    const nodeId = req.user?.nodeId || 'node-admin-01';

    // 1. Supprimer toutes les transactions
    const deletedTxs = await prisma.transaction.deleteMany();

    // 2. Supprimer les logs d'audit de test
    const deletedLogs = await prisma.auditLog.deleteMany();

    // 2b. Supprimer tous les versements et dépôts d'agents
    const deletedDeposits = await prisma.agentDeposit.deleteMany();

    // 3. Remettre les soldes de trésorerie à 0
    await prisma.accountBalance.updateMany({
      data: {
        balance: 0,
        status: 'optimal',
        lastUpdated: new Date(),
      },
    });

    // 4. Trace d'audit certifiée
    await prisma.auditLog.create({
      data: {
        nodeId,
        actorName,
        actorRole: 'admin',
        action: 'SYSTEM_CLEANUP',
        targetType: 'system',
        details: `Nettoyage de production effectué par ${actorName} : ${deletedTxs.count} transaction(s) purgée(s), soldes réinitialisés à 0.`,
        nodeStatus: 'SYNCED',
        priority: 'Critical',
      },
    });

    // 5. Notification temps réel
    realtimeService.broadcast('TRANSACTION_UPDATED', { purgeAll: true });

    return res.json({
      success: true,
      message: `Nettoyage terminé avec succès : ${deletedTxs.count} transaction(s) supprimée(s). Les utilisateurs et configurations sont intacts.`,
      deletedTransactions: deletedTxs.count,
      deletedLogs: deletedLogs.count,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Erreur lors du nettoyage de la base de données.' });
  }
});

export default router;
