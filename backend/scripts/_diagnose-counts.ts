import prisma from '../src/lib/prisma.js';

async function main() {
  const totalActive = await prisma.student.count({ where: { isActive: true } });
  console.log('Total active students:', totalActive);

  const centers = await prisma.center.findMany({ select: { id: true, name: true } });
  console.log('Total centers in DB:', centers.length);

  let sum = 0;
  for (const c of centers) {
    const n = await prisma.student.count({ where: { centerId: c.id, isActive: true } });
    sum += n;
  }
  console.log('Sum of per-center active student counts:', sum);

  // Active students whose centerId does not match any center row
  const orphanCount = await prisma.student.count({
    where: { isActive: true, centerId: { notIn: centers.map(c => c.id) } },
  });
  console.log('Active students with centerId NOT matching any center:', orphanCount);

  // Active students with null centerId (if nullable)
  const allActiveCenterIds = await prisma.student.findMany({
    where: { isActive: true },
    select: { centerId: true },
  });
  const nullCenter = allActiveCenterIds.filter(s => !s.centerId).length;
  console.log('Active students with null/empty centerId:', nullCenter);

  // distinct centerIds among active students not in centers table
  const activeCenterIdSet = new Set(allActiveCenterIds.map(s => s.centerId).filter(Boolean));
  const centerIdSet = new Set(centers.map(c => c.id));
  const missing = [...activeCenterIdSet].filter(id => !centerIdSet.has(id as string));
  console.log('Distinct centerIds referenced by active students but missing from Center table:', missing.length);
  if (missing.length) console.log('Sample missing centerIds:', missing.slice(0, 5));

  // isActive field existence check on Center (skip if not in schema)
  console.log('\n--- Program breakdown raw (no overrides) ---');
  const programCounts = await prisma.student.groupBy({
    by: ['programId'],
    where: { isActive: true },
    _count: { programId: true },
  });
  const programs = await prisma.program.findMany({ where: { id: { in: programCounts.map(p => p.programId) } }, select: { id: true, name: true } });
  let progSum = 0;
  for (const pc of programCounts) {
    const p = programs.find(x => x.id === pc.programId);
    console.log(` - ${p?.name ?? 'Unknown'}: ${pc._count.programId}`);
    progSum += pc._count.programId;
  }
  console.log('Raw program breakdown sum:', progSum);

  // Active students with no programId at all
  const noProgram = await prisma.student.count({ where: { isActive: true, programId: null as any } });
  console.log('Active students with null programId:', noProgram);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
