// Arranca exclusivamente un proyecto efímero; nunca resetea el proyecto de desarrollo.
import { mkdtempSync, cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
const root = resolve(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'sabor-registro-'))
const run = (args, options = {}) =>
  execFileSync('pnpm', ['exec', 'supabase', ...args, '--workdir', work], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  })
let functions
let started = false
let exitCode = 1
try {
  execFileSync('docker', ['info'], { stdio: 'ignore' })
  mkdirSync(join(work, 'supabase'))
  for (const name of ['migrations', 'functions', 'templates', 'seed.sql'])
    cpSync(join(root, 'supabase', name), join(work, 'supabase', name), { recursive: true })
  const config = readFileSync(join(root, 'supabase/config.toml'), 'utf8')
    .replace('project_id = "sabor-del-himalaya"', 'project_id = "sabor-registro-tests"')
    .replaceAll('543', '554')
    .replace('site_url = "http://127.0.0.1:3000"', 'site_url = "http://localhost:3100"')
    .replace('email_sent = 2', 'email_sent = 1000')
  writeFileSync(join(work, 'supabase/config.toml'), config)
  // Rechaza un contenedor existente: el nombre está reservado a este runner.
  const existing = execFileSync(
    'docker',
    ['ps', '-a', '--filter', 'name=^supabase_db_sabor-registro-tests$', '--format', '{{.Names}}'],
    { encoding: 'utf8' },
  ).trim()
  if (existing)
    throw new Error(
      'Ya existe el entorno sabor-registro-tests. Detén la ejecución anterior antes de continuar.',
    )
  started = true
  console.log('Preparando Supabase desechable en puertos 554xx…')
  run(['start', '-x', 'logflare,vector'])
  const status = JSON.parse(run(['status', '-o', 'json']))
  const env = {
    ...process.env,
    SABOR_E2E_URL: 'http://127.0.0.1:55421',
    SABOR_E2E_KEY: status.ANON_KEY,
    SABOR_E2E_SERVICE_KEY: status.SERVICE_ROLE_KEY,
    SABOR_E2E_CONTAINER: 'supabase_db_sabor-registro-tests',
  }
  if (!env.SABOR_E2E_KEY || !env.SABOR_E2E_SERVICE_KEY)
    throw new Error('Faltan las claves locales en supabase status')
  writeFileSync(join(work, 'functions.env'), 'ALLOWED_ORIGINS=http://localhost:3100\n')
  functions = spawn(
    'pnpm',
    [
      'exec',
      'supabase',
      'functions',
      'serve',
      '--workdir',
      work,
      '--no-verify-jwt',
      '--env-file',
      join(work, 'functions.env'),
    ],
    { cwd: root, stdio: 'ignore', env },
  )
  let ready = false
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(`${env.SABOR_E2E_URL}/functions/v1/login-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: env.SABOR_E2E_KEY },
        body: '{}',
      })
      if (response.status === 400) {
        ready = true
        break
      }
    } catch {
      /* esperar al adaptador local */
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  if (!ready) throw new Error('El adaptador local de login no está disponible')
  exitCode = await new Promise((resolve) => {
    const child = spawn('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], {
      cwd: root,
      env,
      stdio: 'inherit',
    })
    child.on('error', () => resolve(1))
    child.on('exit', (code) => resolve(code ?? 1))
  })
} catch (error) {
  if (error?.stderr) {
    const diagnostic = String(error.stderr)
      .split('\n')
      .filter(
        (line) =>
          /error|failed|unhealthy|timeout|denied|not running/i.test(line) &&
          !/key|token|secret|password|authorization|eyJ/i.test(line),
      )
      .slice(-12)
      .join('\n')
    console.error(diagnostic)
  }
  // Los errores de CLI pueden contener credenciales: no volcar stdout/stderr.
  console.error(
    error instanceof Error && !('stderr' in error)
      ? error.message
      : 'No se pudo preparar el entorno local. Comprueba Docker y la CLI de Supabase.',
  )
} finally {
  functions?.kill('SIGTERM')
  if (started) {
    try {
      run(['stop', '--no-backup'])
    } catch {
      console.error(`Limpieza pendiente: pnpm exec supabase stop --no-backup --workdir ${work}`)
    }
  }
}
process.exitCode = exitCode
