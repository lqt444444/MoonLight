/**
 * Cloudflare Worker for Gist Configuration Management (JavaScript Version with new UI)
 */
export default {
	async fetch(request, env, ctx) {
		if (!env.GITHUB_TOKEN || !env.GIST_ID || !env.FILENAME || !env.ADMIN_PASSWORD) {
			return new Response('Server Configuration Error: Missing required environment variables.', { status: 500 });
		}
		const url = new URL(request.url);
		try {
			if (request.method === 'POST' && url.pathname === '/') {
				return await handlePostRequest(request, env);
			}
			if (request.method === 'GET') {
				if (url.pathname === '/') {
					return new Response(generateAuthPage(), { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
				}
				if (url.pathname === '/admin') {
					const password = url.searchParams.get('password');
					if (password === env.ADMIN_PASSWORD) {
						return await handleGetRequest(request, env);
					} else {
						return new Response(generateAuthPage("密码无效，请重试"), { status: 401, headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
					}
				}
			}
			return new Response('Not Found', { status: 404 });
		} catch (error) {
			console.error('Unhandled error:', error);
			const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred.';
			return new Response(errorMessage, { status: 500 });
		}
	},
};

async function handleGetRequest(request, env) {
	const gistContent = await getGistContent(env);
	const settings = parseSettings(gistContent);
	const adminPageHtml = generateAdminPage(settings);
	return new Response(adminPageHtml, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
}

async function handlePostRequest(request, env) {
	const formData = await request.formData();
	if (formData.get('honeypot') !== '') {
		return new Response('Spam detected', { status: 400 });
	}
	const formObject = Object.fromEntries(formData.entries());
	let originalContent = await getGistContent(env);
	for (const key in formObject) {
		if (key === 'honeypot' || key === 'password') continue;
		const value = formObject[key];
		const regex = new RegExp(`(〈${key}〉)(.*?)(?=\\n〈|$)`, 's');
		if (regex.test(originalContent)) {
			originalContent = originalContent.replace(regex, `$1${String(value).trim()}`);
		}
	}
	await updateGistContent(originalContent, env);
	const password = formData.get('password');
	const successHtml = `
		<div style="font-family: sans-serif; text-align: center; color: #fff; padding-top: 50px; text-shadow: 1px 1px 2px rgba(0,0,0,0.5);">
			<h2>保存成功！</h2>
			<p>页面将在 2 秒后自动刷新...</p>
		</div>
		<style>body{background-image: url('https://source.unsplash.com/1920x1080/?nature,pink'); background-size:cover; background-position:center;}</style>
		<meta http-equiv="refresh" content="2;url=/admin?password=${encodeURIComponent(password)}">
	`;
	return new Response(successHtml, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } });
}

async function getGistContent(env) {
	const response = await fetch(`https://api.github.com/gists/${env.GIST_ID}`, {
		headers: {
			'Authorization': `token ${env.GITHUB_TOKEN}`,
			'User-Agent': 'Cloudflare-Worker-Gist-Admin',
			'Accept': 'application/vnd.github.v3+json',
		},
	});
	if (!response.ok) throw new Error(`GitHub API error (get): ${response.status} ${response.statusText}`);
	const data = await response.json();
	if (!data.files || !data.files[env.FILENAME]) {
		throw new Error(`File "${env.FILENAME}" not found in Gist "${env.GIST_ID}".`);
	}
	return data.files[env.FILENAME].content;
}

async function updateGistContent(newContent, env) {
	const body = JSON.stringify({
		files: {
			[env.FILENAME]: { content: newContent },
		},
	});
	const response = await fetch(`https://api.github.com/gists/${env.GIST_ID}`, {
		method: 'PATCH',
		headers: {
			'Authorization': `token ${env.GITHUB_TOKEN}`,
			'User-Agent': 'Cloudflare-Worker-Gist-Admin',
			'Accept': 'application/vnd.github.v3+json',
		},
		body,
	});
	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`GitHub API error (update): ${response.status} - ${errorText}`);
	}
}

function parseSettings(content) {
	const settings = [];
	const regex = /〈([^〉]+)〉(.*?)(?=\n〈|$)/gs;
	let match;
	while ((match = regex.exec(content)) !== null) {
		settings.push({ key: match[1].trim(), value: match[2].trim() });
	}
	return settings;
}

/**
 * Generates the HTML for the beautiful admin management page.
 */
function generateAdminPage(settings) {
	const urlParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
    const password = urlParams.get('password') || '';

	let formFields = settings.map(({ key, value }) => {
		const escapedValue = value.replace(/"/g, '&quot;');
		let field = '';
		if (value === '开' || value === '关') {
			field = `<select name="${key}" id="${key}"><option value="开" ${value === '开' ? 'selected' : ''}>开启</option><option value="关" ${value === '关' ? 'selected' : ''}>关闭</option></select>`;
		} else {
			const rows = value.split('\n').length;
			field = `<textarea name="${key}" id="${key}" rows="${Math.max(2, rows)}">${escapedValue}</textarea>`;
		}
		return `<div class="form-group"><label for="${key}">${key}</label>${field}</div>`;
	}).join('');

	return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>配置管理后台</title>
	<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@300;400;500;700&display=swap" rel="stylesheet">
	<style>
		:root { --accent-color: #ff69b4; --accent-color-dark: #d14d72; --bg-color-light: rgba(255, 255, 255, 0.7); --border-color: rgba(255, 105, 180, 0.5); --shadow-color: rgba(209, 77, 114, 0.2); --text-color: #444; --text-color-light: #666; }
		body { 
			font-family: 'Noto Sans SC', sans-serif; background-image: url('https://api.sretna.cn/api/pe.php'); background-size: cover; background-position: center; background-attachment: fixed;
			display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px 0;
		}
		.container {
			width: 90%; max-width: 800px; background: var(--bg-color-light); backdrop-filter: blur(15px); -webkit-backdrop-filter: blur(15px);
			border-radius: 20px; border: 1px solid rgba(255, 255, 255, 0.2); box-shadow: 0 8px 32px 0 var(--shadow-color);
			padding: 40px; box-sizing: border-box;
		}
		h1 { color: var(--accent-color-dark); text-align: center; margin-top: 0; margin-bottom: 30px; font-weight: 700; }
		.form-group { margin-bottom: 25px; }
		label { display: block; font-weight: 500; margin-bottom: 8px; color: var(--text-color); }
		textarea, select { 
			width: 100%; padding: 12px; border-radius: 10px; border: 1px solid var(--border-color); box-sizing: border-box; font-size: 1rem;
			background: rgba(255, 255, 255, 0.5); color: var(--text-color-light); font-family: 'Noto Sans SC', sans-serif;
		}
		textarea:focus, select:focus { outline: none; border-color: var(--accent-color); box-shadow: 0 0 8px var(--shadow-color); }
		textarea { resize: vertical; }
		.btn { 
			display: block; width: 100%; background: linear-gradient(45deg, var(--accent-color), var(--accent-color-dark)); color: white; padding: 15px 20px;
			border: none; border-radius: 10px; cursor: pointer; font-size: 1.1rem; font-weight: 500; transition: transform 0.2s ease, box-shadow 0.2s ease;
		}
		.btn:hover { transform: scale(1.03); box-shadow: 0 10px 20px -5px var(--shadow-color); }
		.hidden-field { display: none; }
		@media (max-width: 768px) { .container { padding: 25px; } h1 { font-size: 1.8rem; } }
	</style>
	</head><body><div class="container"><h1>配置管理后台</h1>
		<form id="configForm" method="POST">
			<input type="text" name="honeypot" class="hidden-field" value="">
			${formFields}
			<input type="hidden" name="password" id="passwordField">
			<button type="submit" class="btn">保存所有更改</button>
		</form>
	</div>
	<script>
		document.getElementById('configForm').addEventListener('submit', function(e) {
			const password = new URLSearchParams(window.location.search).get('password');
			document.getElementById('passwordField').value = password;
		});
	</script>
	</body></html>`;
}

/**
 * Generates the HTML for the beautiful authentication page.
 */
function generateAuthPage(error = null) {
	const errorMessage = error ? `<p class="error">${error}</p>` : '';
	return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>后台登录</title>
	<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500&display=swap" rel="stylesheet">
	<style>
		:root { --accent-color: #ff69b4; --accent-color-dark: #d14d72; --shadow-color: rgba(209, 77, 114, 0.2); }
		body {
			font-family: 'Noto Sans SC', sans-serif; background-image: url('https://api.sretna.cn/api/pe.php'); background-size: cover; background-position: center;
			display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0;
		}
		.login-box {
			background: rgba(255, 255, 255, 0.7); backdrop-filter: blur(15px); -webkit-backdrop-filter: blur(15px);
			padding: 40px; border-radius: 20px; box-shadow: 0 8px 32px 0 var(--shadow-color); text-align: center;
			border: 1px solid rgba(255, 255, 255, 0.2);
		}
		h2 { margin-top: 0; color: var(--accent-color-dark); }
		.input-group { display: flex; margin-top: 25px; }
		input[type="password"] {
			width: 220px; padding: 12px; border: 1px solid rgba(255, 105, 180, 0.5); border-right: none;
			border-radius: 10px 0 0 10px; background: rgba(255, 255, 255, 0.5); outline: none; font-size: 1rem;
		}
		button {
			padding: 12px 20px; border: none; border-radius: 0 10px 10px 0; background: linear-gradient(45deg, var(--accent-color), var(--accent-color-dark));
			color: white; cursor: pointer; font-size: 1rem; transition: transform 0.2s ease;
		}
		button:hover { transform: scale(1.05); }
		.error { color: #D8000C; background-color: #FFD2D2; padding: 10px; border-radius: 8px; margin-top: 20px; }
	</style>
	</head><body><div class="login-box"><h2>后台安全登录</h2>
		${errorMessage}
		<form action="/admin" method="GET" class="input-group">
			<input type="password" name="password" required autofocus placeholder="请输入访问密码">
			<button type="submit">进入</button>
		</form>
	</div></body></html>`;
}