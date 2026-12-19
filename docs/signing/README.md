# 核对 Personal Workspace 0.7.0

从[发行页](https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/tag/v0.7.0)获取安装包。请从你信任的渠道核对本页的哈希或公钥指纹。下载文件与校验材料同时被篡改时，只比较两者无法确认来源。

## 只下载了安装包

在下载目录打开 PowerShell，运行下列命令。报错或结果不符时请停止安装。

```powershell
$file = '.\Personal-Workspace-Setup-0.7.0-x64.exe'
$expected = '3B4D203999833B27C58780BF42727949CF78650BD91A4E70C0CC18FE10A22A63'
if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
    throw '安装包校验失败，请停止安装'
}
'安装包 SHA-256 一致'
```

## 验证全部附件

在同一个目录放入发行页的六个附件，包括安装程序、`timetable-sample.tsv`、`Personal-Workspace-CodeSigning.cer`、`allowed_signers`、`SHA256SUMS.txt` 和 `SHA256SUMS.txt.sig`。保留文件原名与换行符。下列命令需要支持 `ssh-keygen -Y` 的 OpenSSH。

```powershell
$expectedKeyFile = 'C064A7B7B17A1F4298731532E3E3DCCD8B49D9FF8226F1EE38E3FF76F9341BC0'
if ((Get-FileHash -LiteralPath .\allowed_signers).Hash -ne $expectedKeyFile) {
    throw '公钥文件不匹配'
}
cmd.exe /d /c 'ssh-keygen -Y verify -f allowed_signers -I 102451615+IYngSnowSL@users.noreply.github.com -n file -s SHA256SUMS.txt.sig < SHA256SUMS.txt'
if ($LASTEXITCODE -ne 0) { throw '清单签名无效' }
foreach ($line in Get-Content -LiteralPath .\SHA256SUMS.txt) {
    $digest, $name = $line -split '  ', 2
    if ((Get-FileHash -LiteralPath $name -ErrorAction Stop).Hash -ne $digest) {
        throw "文件校验失败 $name"
    }
    "通过 $name"
}
```

先核对[项目公钥文件](allowed_signers)，然后用原始文件字节验证清单的 Ed25519 签名，最后逐个比对 SHA-256。发布密钥指纹为 `SHA256:fX/ti6mhb00z5CJXTAfvx9KN1JmN1f+dXl59RzjcO9E`。

## Windows 数字签名

主程序和安装程序均带有 SHA-256 Authenticode 签名和 DigiCert 时间戳。项目使用自签名证书，Windows 默认不信任其证书链，可能提示未知发布者。时间戳只用于确认签名时间。不要为消除提示将该证书导入受信任的根证书存储。

| 项目 | 0.7.0 的值 |
| --- | --- |
| 证书主题 | `CN=Personal Workspace (IYngSnowSL)` |
| [公开证书](Personal-Workspace-CodeSigning.cer) SHA-256 | `D7E30DCF5775C0B215B7C51E466FDC6F7A9CC7347127E2F933939F1AD6EE3FD4` |

可在文件属性的「数字签名」中查看签名者与时间戳，或运行下列 PowerShell 命令。自签名证书可能返回 `UnknownError` 并说明证书链终止于不受信任的根。请同时核对文件哈希和清单签名。

```powershell
Get-AuthenticodeSignature -LiteralPath '.\Personal-Workspace-Setup-0.7.0-x64.exe' |
    Format-List Status, StatusMessage, SignerCertificate, TimeStamperCertificate
```

## 验证版本标签

在克隆的仓库根目录，使用支持 SSH 签名的 Git 和 OpenSSH。先独立核对上述密钥指纹，再执行下列命令。配置仅对这一条 Git 命令生效。

```powershell
git -c gpg.ssh.allowedSignersFile=docs/signing/allowed_signers verify-tag v0.7.0
```

GitHub 的标签认证取决于账户登记的签名公钥。本地命令直接使用指定的公钥验签。

## 签名构建

自行分发时使用自己的代码签名证书。Windows 上可从个人证书库选择带私钥的证书，安装 Windows SDK 后，按本机情况填写证书指纹和 SignTool 路径。构建时需要访问时间戳服务。

```powershell
Get-ChildItem -Path Cert:\CurrentUser\My -CodeSigningCert | Select-Object Subject, Thumbprint, HasPrivateKey
$env:SIGNTOOL_PATH = 'C:\Program Files (x86)\Windows Kits\10\bin\10.0.22621.0\x64\signtool.exe'
$thumbprint = '替换为自己的证书指纹'
npm run dist:signed -- --config.win.signtoolOptions.certificateSha1=$thumbprint
```

`certificateSha1` 用于在证书库里选取证书，文件摘要算法配置为 SHA-256。构建流程不上传安装包。普通本地构建可用 `npm run dist`，不需要证书。
