module Test.Parsing (runTests) where

import Prelude hiding (between)

import Control.Alt ((<|>))
import Control.Lazy (fix)
import Data.Array as Array
import Data.Either (Either(..))
import Data.Foldable (foldl)
import Data.Int as Int
import Data.List as List
import Data.Maybe (Maybe(..))
import Data.String.CodeUnits as CU
import Effect (Effect)
import Parsing (Parser, fail, runParser)
import Parsing.Combinators (between, chainl1, sepBy, try)
import Parsing.String (char, eof, string)
import Parsing.String.Basic (digit, letter, skipSpaces)
import Test.Assert (assertEqual)

-- Mini arithmetic expression parser (tests fix, chainl1, between, <|> , try, backtracking)
data Expr
  = Lit Int
  | Add Expr Expr
  | Sub Expr Expr
  | Mul Expr Expr

eval :: Expr -> Int
eval = case _ of
  Lit n -> n
  Add a b -> eval a + eval b
  Sub a b -> eval a - eval b
  Mul a b -> eval a * eval b

lexeme :: forall a. Parser String a -> Parser String a
lexeme p = p <* skipSpaces

intParser :: Parser String Int
intParser = lexeme do
  ds <- Array.some digit
  let s = CU.fromCharArray ds
  case Int.fromString s of
    Just n -> pure n
    Nothing -> fail "expected integer"

exprParser :: Parser String Expr
exprParser = fix \expr ->
  let
    atom =
      between (lexeme (char '(')) (lexeme (char ')')) expr
        <|> (Lit <$> intParser)
    mulOp = (lexeme (char '*') $> Mul)
    addOp = (lexeme (char '+') $> Add) <|> (lexeme (char '-') $> Sub)
    term = chainl1 atom mulOp
  in
    chainl1 term addOp

csvRowParser :: Parser String (Array String)
csvRowParser = do
  cells <- sepBy cell (char ',')
  eof
  pure (Array.fromFoldable cells)
  where
  cell = do
    cs <- Array.many (letter <|> digit)
    pure (CU.fromCharArray cs)

runTests :: Effect Int
runTests = do
  let evalStr s = map eval (runParser s (skipSpaces *> exprParser <* eof))
  assertEqual { expected: Right 14, actual: evalStr "2 + 3 * 4" }
  assertEqual { expected: Right 20, actual: evalStr "(2 + 3) * 4" }
  assertEqual { expected: Right 5, actual: evalStr "10 - 3 - 2" }
  assertEqual { expected: Right 42, actual: evalStr " ( 1 + 2 ) * ( 3 + 4 ) * 2 " }
  assertEqual
    { expected: true
    , actual: case evalStr "2 + * 3" of
        Left _ -> true
        Right _ -> false
    }
  -- CSV row parsing
  assertEqual { expected: Right [ "alpha", "beta2", "gamma" ], actual: runParser "alpha,beta2,gamma" csvRowParser }
  -- Backtracking with try
  let keyword = try (string "forall" $> "KW_FORALL") <|> (string "for" $> "KW_FOR")
  assertEqual { expected: Right "KW_FORALL", actual: runParser "forall" keyword }
  assertEqual { expected: Right "KW_FOR", actual: runParser "for" keyword }
  -- Repeated parsing of 50 terms
  let sumInput = foldl (\acc i -> if i == 1 then "1" else acc <> " + " <> show i) "" (Array.range 1 50)
  assertEqual { expected: Right 1275, actual: evalStr sumInput }
  assertEqual { expected: Right (List.fromFoldable [ 1, 2, 3 ]), actual: runParser "1,2,3" (sepBy intParser (char ',')) }
  pure 10
