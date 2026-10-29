import { useEffect, useState } from 'react'
import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text, View } from 'react-native'
import { LATEST_SCHEMA_VERSION, migrate, openDatabase, readSchemaVersion } from './src/db/database'

interface Check {
  fileVersion: number
  latestVersion: number
  migratedFrom: number
}

/** Opens the database, brings it up to date with the desktop's migrations and reports versions. */
function checkDatabase(): Check {
  const db = openDatabase()
  try {
    const { from } = migrate(db)
    return {
      fileVersion: readSchemaVersion(db),
      latestVersion: LATEST_SCHEMA_VERSION,
      migratedFrom: from
    }
  } finally {
    db.close()
  }
}

export default function App() {
  const [check, setCheck] = useState<Check | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    try {
      const result = checkDatabase()
      console.log(
        `OSTLER07 schema file=${result.fileVersion} latest=${result.latestVersion} from=${result.migratedFrom}`
      )
      setCheck(result)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.log(`OSTLER07 FAIL ${message}`)
      setFailure(message)
    }
  }, [])

  const matches = check !== null && check.fileVersion === check.latestVersion

  return (
    <View style={styles.container}>
      {failure !== null && (
        <Text style={styles.bad}>The database could not be set up: {failure}</Text>
      )}
      {check !== null && (
        <>
          <Text style={styles.line}>Database schema version: {check.fileVersion}</Text>
          <Text style={styles.line}>Latest known version: {check.latestVersion}</Text>
          <Text style={matches ? styles.good : styles.bad}>
            {matches ? 'Versions match' : 'Versions differ'}
          </Text>
        </>
      )}
      {check === null && failure === null && (
        <Text style={styles.line}>Setting up the database…</Text>
      )}
      <StatusBar style="auto" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  line: { fontSize: 16 },
  good: { fontSize: 18, fontWeight: '600', color: '#1a7f37' },
  bad: { fontSize: 18, fontWeight: '600', color: '#b42318' }
})
