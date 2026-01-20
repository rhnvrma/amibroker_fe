const fs = require('fs');
try {
    const content = fs.readFileSync('.next/server/chunks/829.js', 'utf8');
    const index = content.indexOf('packageName');
    if (index !== -1) {
        console.log('Found match:');
        console.log(content.substring(Math.max(0, index - 200), Math.min(content.length, index + 200)));
    } else {
        console.log('Not found in file.');
    }
} catch (e) {
    console.error(e);
}
