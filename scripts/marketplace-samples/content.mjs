// Original, deliberately small learning examples for local functional testing.
// Each topic supplies actual questions, explanations and study notes to every format.
const topic = (slug, title, category, notes, questions) => ({ slug, title, category, notes,
  questions: questions.map(([prompt, correct, wrong, explanation]) => ({ prompt, options: [correct, ...wrong], correctAnswer: 0, explanation })) });
export const topics = [
  topic('fractions', 'Fractions', 'Mathematics', ['A fraction represents equal parts of a whole.', 'Equivalent fractions name the same value.', 'Use a common denominator before adding unlike fractions.'], [
    ['What is one half plus one quarter?', '3/4', ['1/4', '2/6', '1/8'], 'One half is two quarters, so the sum is three quarters.'],
    ['Which fraction equals one half?', '2/4', ['1/4', '3/4', '2/3'], 'Dividing the numerator and denominator of 2/4 by two gives 1/2.'],
    ['What is three quarters of 20?', '15', ['5', '10', '18'], 'Divide 20 into four parts of five, then take three parts.'],
  ]),
  topic('cells', 'Cells and Organelles', 'Science', ['Cells are basic structural units of living organisms.', 'The nucleus contains most genetic material in a typical animal cell.', 'The cell membrane helps regulate movement into and out of the cell.'], [
    ['Which structure contains most DNA in a typical animal cell?', 'Nucleus', ['Ribosome', 'Cell membrane', 'Cytoplasm'], 'The nucleus contains most of the cell\'s genetic material.'],
    ['Which organelle carries out photosynthesis in plants?', 'Chloroplast', ['Nucleus', 'Ribosome', 'Lysosome'], 'Chloroplasts use light energy during photosynthesis.'],
    ['Which structure forms the outer boundary of an animal cell?', 'Cell membrane', ['Cell wall', 'Chloroplast', 'Nucleolus'], 'Animal cells have a cell membrane and do not have a cell wall.'],
  ]),
  topic('binary', 'Binary Numbers', 'Technology', ['Binary uses the digits zero and one.', 'Place values increase by powers of two.', 'A byte contains eight bits.'], [
    ['What is binary 101 in decimal?', '5', ['3', '4', '6'], 'The place values are four, two and one: four plus one equals five.'],
    ['How many bits form one byte?', '8', ['2', '4', '16'], 'A byte is a group of eight bits.'],
    ['Which digits are used in binary notation?', '0 and 1', ['1 and 2', '0 through 7', '0 through 9'], 'Binary is base two and uses zero and one.'],
  ]),
  topic('grammar', 'English Grammar', 'Languages', ['A noun can name a person, place or thing.', 'A verb can describe an action or state.', 'Subject and verb normally agree in number.'], [
    ['Which word is a noun in the sentence The bird sings?', 'bird', ['The', 'sings', 'None'], 'Bird names the subject of the sentence.'],
    ['Choose the standard present-tense form: She ___ every day.', 'walks', ['walk', 'walking', 'walked'], 'The third-person singular subject she takes walks in this sentence.'],
    ['Which word describes an action?', 'run', ['blue', 'table', 'quiet'], 'Run can function as an action verb.'],
  ]),
  topic('budgeting', 'Budget Planning', 'Business', ['A budget records planned income and expenses.', 'A surplus occurs when income exceeds expenses.', 'Separate fixed and variable costs when planning.'], [
    ['Income is 1000 and expenses are 750. What is the surplus?', '250', ['1750', '750', '1250'], 'Subtract expenses from income: 1000 minus 750 is 250.'],
    ['Which expense is normally fixed over a monthly rental agreement?', 'Monthly rent', ['Daily snacks', 'Optional gifts', 'Extra travel'], 'The agreed rent is normally a fixed monthly amount.'],
    ['What does a budget compare?', 'Planned income and expenses', ['Only profits', 'Only sales', 'Only tax rates'], 'A budget brings expected income and spending together.'],
  ]),
  topic('study-planning', 'Study Planning', 'General', ['Break a learning goal into specific tasks.', 'Space practice sessions over time.', 'Use practice questions to check understanding.'], [
    ['Which study goal is the most specific?', 'Complete ten fraction problems today', ['Study more', 'Become perfect', 'Read something'], 'A specific task has a clear scope and time.'],
    ['Which activity directly tests recall?', 'Answering a question without notes', ['Copying a heading', 'Changing a font', 'Sorting stationery'], 'Retrieving an answer from memory tests recall.'],
    ['What should you do after finding a mistake in practice?', 'Review the reasoning and try again', ['Ignore it', 'Delete all notes', 'Skip the subject forever'], 'Reviewing the cause of the error supports the next attempt.'],
  ]),
  topic('algebra', 'Algebra Foundations', 'Mathematics', ['A variable represents an unknown or changing quantity.', 'Keep equations balanced by applying an operation to both sides.', 'Combine like terms before solving.'], [
    ['Solve x + 7 = 12.', '5', ['4', '7', '19'], 'Subtract seven from both sides to get x equals five.'],
    ['Simplify 3x + 2x.', '5x', ['6x', '5x squared', 'x'], 'The coefficients of the like terms add to five.'],
    ['Solve 4x = 20.', '5', ['4', '16', '24'], 'Divide both sides by four.'],
  ]),
  topic('solar-system', 'Solar System', 'Science', ['The Sun is a star at the center of our solar system.', 'Earth orbits the Sun.', 'The Moon is Earth\'s natural satellite.'], [
    ['Which object is a star?', 'The Sun', ['Earth', 'Mars', 'The Moon'], 'The Sun produces energy as a star.'],
    ['Which planet is third from the Sun?', 'Earth', ['Venus', 'Mars', 'Jupiter'], 'The first three planets are Mercury, Venus and Earth.'],
    ['What does the Moon orbit?', 'Earth', ['Mars', 'Venus', 'Jupiter'], 'The Moon is Earth\'s natural satellite.'],
  ]),
  topic('http', 'Web Request Basics', 'Technology', ['A browser sends HTTP requests to a server.', 'A URL identifies a resource.', 'HTTP methods describe the intent of a request.'], [
    ['Which HTTP method is normally used to retrieve a resource?', 'GET', ['POST', 'DELETE', 'PATCH'], 'GET requests a representation of a resource.'],
    ['What does a URL identify?', 'A resource location', ['Only a password', 'Only a font', 'A screen size'], 'A URL identifies the location of a resource.'],
    ['Which status code means Not Found?', '404', ['200', '201', '204'], 'HTTP 404 indicates that the requested resource was not found.'],
  ]),
  topic('vocabulary', 'Vocabulary Practice', 'Languages', ['A synonym has a similar meaning.', 'An antonym has an opposite meaning.', 'Context helps determine the meaning of a word.'], [
    ['Which word is a synonym of rapid?', 'fast', ['slow', 'late', 'quiet'], 'Rapid and fast have similar meanings.'],
    ['Which word is an antonym of empty?', 'full', ['blank', 'vacant', 'bare'], 'Full expresses the opposite of empty.'],
    ['Which word best completes: The instructions were clear and easy to ___.', 'understand', ['forgetting', 'silently', 'heavier'], 'Understand fits both the meaning and grammar of the sentence.'],
  ]),
  topic('projects', 'Project Planning', 'Business', ['A milestone marks a significant point in a project.', 'A dependency links tasks that rely on one another.', 'Assign clear responsibilities and review progress.'], [
    ['What is a project milestone?', 'A significant checkpoint', ['Every minute of work', 'A payment card', 'A type of file'], 'A milestone marks an important checkpoint or achievement.'],
    ['Task B needs the output of Task A. What is this relationship?', 'A dependency', ['A surplus', 'A synonym', 'A discount'], 'Task B depends on the completion or output of Task A.'],
    ['Which plan makes responsibility clearest?', 'A named owner for each task', ['No task owners', 'Only a color scheme', 'A list without actions'], 'Assigning an owner makes responsibility explicit.'],
  ]),
  topic('geography', 'World Geography', 'General', ['A map uses symbols to represent places.', 'A compass rose indicates direction.', 'Latitude measures angular distance north or south of the equator.'], [
    ['Which direction is opposite to north?', 'South', ['East', 'West', 'Northeast'], 'South is opposite to north.'],
    ['What is the latitude of the equator?', '0 degrees', ['90 degrees north', '90 degrees south', '180 degrees'], 'The equator is the reference line at zero latitude.'],
    ['Which ocean lies between Africa and Australia?', 'Indian Ocean', ['Arctic Ocean', 'Southern Ocean', 'Atlantic Ocean'], 'The Indian Ocean lies east of Africa and west of Australia.'],
  ]),
  topic('percentages', 'Percentages', 'Mathematics', ['Percent means per hundred.', 'Convert a percentage to a decimal by dividing by 100.', 'Calculate a percentage of an amount by multiplication.'], [
    ['What is 20 percent of 50?', '10', ['5', '20', '25'], 'Multiply 50 by 0.20 to get 10.'],
    ['Write 25 percent as a decimal.', '0.25', ['2.5', '25', '0.025'], 'Divide 25 by 100 to obtain 0.25.'],
    ['A price of 80 is reduced by 10 percent. What is the new price?', '72', ['70', '78', '88'], 'Ten percent of 80 is eight; subtract eight to obtain 72.'],
  ]),
  topic('forces', 'Forces and Motion', 'Science', ['A force is a push or pull.', 'The SI unit of force is the newton.', 'Friction can oppose relative motion between surfaces.'], [
    ['What is the SI unit of force?', 'Newton', ['Metre', 'Second', 'Kelvin'], 'Force is measured in newtons.'],
    ['Which force can oppose sliding motion?', 'Friction', ['Brightness', 'Volume', 'Temperature'], 'Friction acts between surfaces and can oppose their sliding motion.'],
    ['What is a force?', 'A push or pull', ['A color', 'A distance only', 'A time interval'], 'A force can be described as a push or pull.'],
  ]),
  topic('sql', 'SQL Foundations', 'Technology', ['A table organizes records into rows and columns.', 'SELECT retrieves data.', 'WHERE filters rows according to a condition.'], [
    ['Which SQL keyword retrieves data?', 'SELECT', ['PAINT', 'PRINTSCREEN', 'BROWSE'], 'SELECT retrieves data from a query.'],
    ['Which clause filters rows?', 'WHERE', ['FONT', 'COLOR', 'WINDOW'], 'WHERE applies a condition to select matching rows.'],
    ['What does a row normally represent?', 'A record', ['Only a column name', 'A database password', 'A screen pixel'], 'A row contains the fields for one record.'],
  ]),
  topic('reading', 'Reading Comprehension', 'Languages', ['The main idea is the central point of a passage.', 'Details support or explain the main idea.', 'An inference uses evidence and reasoning.'], [
    ['What is the main idea of a passage?', 'Its central point', ['Its longest word', 'Its last punctuation mark', 'Its page number'], 'The main idea expresses the passage\'s central point.'],
    ['What should support an inference?', 'Evidence from the text', ['Only a random guess', 'The font size', 'The paper color'], 'An inference connects textual evidence with reasoning.'],
    ['Which is a supporting detail for Plants need water?', 'Roots absorb water from soil', ['Books have covers', 'Roads carry traffic', 'A triangle has three sides'], 'The detail directly explains how plants obtain water.'],
  ]),
  topic('marketing', 'Marketing Foundations', 'Business', ['An audience is the group a message is intended to reach.', 'A value proposition explains a benefit to a customer.', 'Use clear, accurate descriptions rather than unsupported claims.'], [
    ['What is a target audience?', 'The intended group of customers', ['Every filename', 'A printing method', 'A database index'], 'The target audience is the group a message or offer aims to reach.'],
    ['What does a value proposition explain?', 'A useful benefit to the customer', ['Only a logo color', 'Only an office address', 'Only a password'], 'It explains why the offer may be valuable to the customer.'],
    ['Which description is the most specific?', 'Includes three algebra practice sheets', ['Best product ever', 'Perfect for everyone', 'Guaranteed success always'], 'The description states a concrete, verifiable feature.'],
  ]),
  topic('geometry', 'Geometry Essentials', 'Mathematics', ['A triangle has three sides.', 'The area of a rectangle is length times width.', 'A right angle measures 90 degrees.'], [
    ['How many sides does a triangle have?', '3', ['2', '4', '5'], 'A triangle is a polygon with three sides.'],
    ['What is the area of a rectangle 6 units long and 4 units wide?', '24 square units', ['10 square units', '20 square units', '48 square units'], 'Multiply length by width: six times four is 24.'],
    ['How many degrees are in a right angle?', '90', ['45', '60', '180'], 'A right angle measures 90 degrees.'],
  ]),
  topic('electricity', 'Electric Circuits', 'Science', ['A closed circuit provides a continuous path for current.', 'A switch can open or close a circuit.', 'Conductors allow electric charge to move readily.'], [
    ['What kind of path allows current in a simple circuit?', 'A closed path', ['A broken path', 'No connection', 'Only an illustration'], 'A closed circuit provides a continuous conducting path.'],
    ['Which component opens or closes a circuit?', 'Switch', ['Ruler', 'Lens', 'Thermometer'], 'A switch controls whether the conducting path is complete.'],
    ['Which material is commonly used as an electrical conductor?', 'Copper', ['Dry rubber', 'Glass', 'Dry plastic'], 'Copper conducts electricity and is commonly used in wiring.'],
  ]),
  topic('javascript', 'JavaScript Basics', 'Technology', ['A variable stores a value.', 'An array holds an ordered collection.', 'A function groups reusable instructions.'], [
    ['Which structure represents an ordered collection?', 'Array', ['A CSS color', 'An image format', 'A network port'], 'An array holds values in an ordered collection.'],
    ['What does a function group?', 'Reusable instructions', ['Only images', 'Only network cables', 'Only font names'], 'A function groups instructions that can be called and reused.'],
    ['What is the result of 2 + 3 when both values are numbers?', '5', ['23', '6', '1'], 'Numeric addition produces five.'],
  ]),
];

export const SAMPLE_BATCH = 'qf-marketplace-samples-v1';
export const formats = ['quiz', 'pdf', 'spreadsheet', 'json', 'bundle'];
export const statuses = ['published', 'draft', 'pending_review', 'archived'];
const labels = { quiz: 'Quiz Practice', pdf: 'Study Guide PDF', spreadsheet: 'Practice Workbook', json: 'Question Bank JSON', bundle: 'Learning Bundle' };
export function buildSamples() {
  return Array.from({ length: 100 }, (_, index) => {
    const format = formats[index % formats.length];
    const lesson = topics[(Math.floor(index / 5) * 3 + (index % 5) * 7) % topics.length];
    const number = String(index + 1).padStart(3, '0');
    return { key: `${SAMPLE_BATCH}-${number}`, number, format, status: statuses[Math.floor(index / 25)], topic: lesson,
      title: `[Sample ${number}] ${lesson.title} ${labels[format]}`,
      price: index % 2 === 0 ? 0 : [2.99, 4.99, 7.99][index % 3], currency: 'USD',
      difficulty: ['Beginner', 'Intermediate', 'All Levels'][Math.floor(index / 5) % 3],
      extension: format === 'spreadsheet' ? (Math.floor(index / 5) % 2 ? 'csv' : 'xlsx') : format,
    };
  });
}
