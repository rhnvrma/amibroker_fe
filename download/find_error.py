
try:
    with open('.next/server/chunks/829.js', 'r', encoding='utf-8') as f:
        content = f.read()
        index = content.find('packageName')
        if index != -1:
            print("Found match:")
            start = max(0, index - 200)
            end = min(len(content), index + 200)
            print(content[start:end])
        else:
            print("Not found in file.")
except Exception as e:
    print(e)
