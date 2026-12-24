module Test.Strings (runTests) where

import Prelude

import Data.CodePoint.Unicode as Unicode
import Data.Maybe (Maybe(..))
import Data.String as String
import Data.String.CodePoints as CP
import Data.String.CodeUnits as CU
import Effect (Effect)
import Test.Assert (assertEqual)

runTests :: Effect Int
runTests = do
  assertEqual { expected: 11, actual: String.length "hello world" }
  assertEqual { expected: [ "a", "b", "c" ], actual: String.split (String.Pattern ",") "a,b,c" }
  assertEqual { expected: "a-b-c", actual: String.joinWith "-" [ "a", "b", "c" ] }
  assertEqual { expected: "hello", actual: String.trim "  \t\nhello \r\n " }
  assertEqual { expected: "HELLO", actual: String.toUpper "HeLLo" }
  assertEqual { expected: "hello", actual: String.toLower "HeLLo" }
  assertEqual { expected: true, actual: String.contains (String.Pattern "script") "purescript" }
  assertEqual { expected: false, actual: String.contains (String.Pattern "haskell") "purescript" }
  assertEqual { expected: Just "script", actual: String.stripPrefix (String.Pattern "pure") "purescript" }
  assertEqual { expected: Just "pure", actual: String.stripSuffix (String.Pattern "script") "purescript" }
  assertEqual { expected: "bpurs-bpurs", actual: String.replaceAll (String.Pattern "purs") (String.Replacement "bpurs") "purs-purs" }
  assertEqual { expected: "pure", actual: String.take 4 "purescript" }
  assertEqual { expected: "script", actual: String.drop 4 "purescript" }
  assertEqual { expected: Just 4, actual: String.indexOf (String.Pattern "script") "purescript" }
  -- Unicode surrogate pairs (emoji = 1 code point, 2 UTF-16 code units)
  let emoji = "🚀"
  assertEqual { expected: 1, actual: CP.length emoji }
  assertEqual { expected: 2, actual: CU.length emoji }
  assertEqual { expected: "a🚀", actual: CP.take 2 "a🚀b" }
  assertEqual { expected: true, actual: Unicode.isAlpha (CP.codePointFromChar 'λ') }
  assertEqual { expected: true, actual: Unicode.isDecDigit (CP.codePointFromChar '7') }
  assertEqual { expected: false, actual: Unicode.isUpper (CP.codePointFromChar 'a') }
  pure 20
