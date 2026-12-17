/**
 * 把 SLURM 客户端 stderr 里的已知集群侧故障翻成人话。
 *
 * 背景（2026-12-17 真实发生）：`squeue --me --json` 在集群挂的时候
 * **退出码仍是 0**，JSON 里的 `errors` 数组只剩一句没有信息量的
 * `function 0x7f389ee33ae0 failed`；真正的原因全在 stderr 里：
 *
 *   squeue: error: slurm_persist_conn_open_without_init: failed to open persistent
 *   connection to host:localhost:6819: Connection refused
 *   squeue: error: DBD_GET_QOS failure: Connection refused
 *
 * 只读 JSON 只能报"调度器返回错误：function 0x7f389ee33ae0 failed"，
 * 用户既不知道这是集群侧坏了，也不知道该等还是该改配置。
 *
 * 只认几种确定性的模式，认不出返回 `null`——交给调用方原有兜底，不猜、不吞。
 */

const DBD_REFUSED = /slurm_persist_conn_open_without_init|dbd_get_qos|failed to open persistent connection to host:/i
const HOST_PORT = /host:([A-Za-z0-9._-]+:\d+)/i

/**
 * 从 stderr（可选带上 JSON 的 `errors` 描述）里识别已知故障。
 *
 * 返回一句可以直接显示给用户的话；不是已知故障返回 `null`。
 */
export function explainSlurmFailure(stderr: string, jsonErrors?: string | null): string | null {
  const text = (stderr ?? '').trim()
  const fromError = (jsonErrors ?? '').trim()
  const probe = `${text}\n${fromError}`.toLowerCase()
  if (!probe.trim()) return null

  if (DBD_REFUSED.test(text) || DBD_REFUSED.test(fromError)) {
    const target = HOST_PORT.exec(text)?.[1] ?? HOST_PORT.exec(fromError)?.[1] ?? 'localhost:6819'
    return (
      `集群的调度器数据库（slurmdbd）连不上：${target} 拒绝连接。` +
      '这是集群侧故障，不是本机配置问题——squeue 取队列时要向它查 QOS/账号信息。' +
      '稍等几分钟再试；一直这样找集群管理员。'
    )
  }

  if (
    probe.includes('unable to contact slurm controller') ||
    probe.includes('slurmctld') && (probe.includes('not responding') || probe.includes('unable to connect'))
  ) {
    return '连不上 SLURM 的主控进程（slurmctld）——集群调度器此刻没有响应。稍后重试；一直这样就找管理员。'
  }

  if (probe.includes('socket timed out')) {
    return 'SLURM 主控（slurmctld）响应超时——集群可能正在忙。稍等片刻再试。'
  }

  return null
}
