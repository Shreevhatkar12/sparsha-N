import prisma from '../src/lib/prisma.js';

async function main() {
  const programs = await prisma.program.findMany({ select: { id: true, name: true, code: true, isActive: true } });
  console.log(JSON.stringify(programs, null, 2));

  const stds = await prisma.student.findMany({ where: { isActive: true }, select: { standard: true }, distinct: ['standard'] });
  console.log('Distinct standards:', stds.map(s => s.standard));

  const aipExams = await prisma.exam.findMany({
    where: { examType: { in: ['AIP Baseline', 'AIP Endline'] } },
    select: { id: true, examType: true, examDate: true, standards: true, programId: true, program: { select: { name: true } } },
  });
  console.log('AIP exams count:', aipExams.length);
  console.log(JSON.stringify(aipExams, null, 2));
}

main().catch(console.error).finally(() => prisma.$disconnect());
